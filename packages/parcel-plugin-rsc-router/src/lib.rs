use std::collections::{HashMap, HashSet};
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::Instant;

use parcel_plugin::{
  Asset, BuildMode, BuildSuccess, BundleGraph, CodeFrame, CodeHighlight, Config, Dependency,
  Diagnostic, Environment, LogLevel, Options, Plugin, ResolveResult, Tag, register_plugin, tag,
};
use serde::{Deserialize, Serialize};
use wax::Glob;

const ROUTER_PACKAGE_NAME: &str = "@renr/parcel-rsc-router";
const PACKAGE_NAME: &str = "@renr/parcel-plugin-rsc-router";
const CONFIG_PACKAGE_NAME: &str = "@renr/parcel-config-rsc-router";
const LEGACY_PACKAGE_NAME: &str = "@renr/parcel-reporter-rsc-router";
const VIRTUAL_PRERENDER_SPECIFIER: &str = "virtual:parcel-rsc-router/prerender";
const VIRTUAL_PRERENDER_MODULE_FILE: &str = "__parcel_rsc_prerender__.ts";
const WORKER_IPC_PREFIX: &str = "__PARCEL_RSC_WORKER_IPC__";
const WORKER_MAX_RUNS: u64 = 50;
const WORKER_MAX_RSS_BYTES: u64 = 768 * 1024 * 1024;
const ALLOWED_EXTENSIONS: &[&str] = &[".tsx", ".mdx", ".ts", ".jsx", ".js", ".md"];
const DISALLOWED_CHARS: &[char] = &[
  ' ', '\t', '\n', '\r', '\\', '?', '#', ':', '*', '<', '>', '|', '!', '$', '%',
];

/// Marks the virtual prerender module so `build_success` finds its bundle directly
/// via `BundleGraph::assets_tagged` without scanning JS bundle contents on disk.
static PRERENDER_ENTRY: Tag = tag!("prerender-entry");

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReporterConfig {
  source: Option<String>,
  output: Option<String>,
}

#[derive(Debug, Default, Clone, Deserialize)]
struct PackageJson {
  name: Option<String>,
  source: Option<serde_json::Value>,
  #[serde(rename = "@renr/parcel-plugin-rsc-router")]
  plugin_config: Option<ReporterConfig>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GeneratedRouteData {
  pub path: String,
  pub slug: String,
  pub rsc: String,
  pub html: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GeneratedRouteNode {
  pub path: String,
  pub slug: String,
  pub html: String,
  pub rsc: String,
  pub children: Vec<GeneratedRouteNode>,
}

#[derive(Default)]
struct RouteCache {
  page_paths: Vec<String>,
  last_bundle_hashes: HashMap<PathBuf, (u64, u64)>,
}

#[derive(Debug, Clone)]
struct ResolvedPagesGlob {
  pattern: String,
  pages_dir: PathBuf,
  sub_glob: String,
}

#[derive(Debug, Clone)]
struct ResolvedProjectConfig {
  root_dir: PathBuf,
  pkg_path: PathBuf,
  pages: Option<ResolvedPagesGlob>,
  output_path: PathBuf,
}

pub struct RscRouterPlugin {
  config: ResolvedProjectConfig,
  cache: Mutex<RouteCache>,
}

impl RscRouterPlugin {
  fn resolve_project_config(
    config: &Config,
    options: &Options,
  ) -> Result<ResolvedProjectConfig, Diagnostic> {
    let inline = if config.bytes().is_empty() {
      ReporterConfig::default()
    } else {
      serde_json::from_slice::<ReporterConfig>(config.bytes())
        .map_err(|err| Diagnostic::new(format!("Invalid {PACKAGE_NAME} configuration: {err}")))?
    };

    let rc_dir = config
      .path()
      .parent()
      .filter(|p| !p.as_os_str().is_empty())
      .map(Path::to_path_buf);
    let project_root = options.project_root();
    let cwd_opt = std::env::current_dir().ok();

    let (root_dir, pkg_path, pkg_config, chosen_source, source_from_rc) =
      if inline.source.is_some() {
        let root_dir = rc_dir.clone().unwrap_or_else(|| project_root.clone());
        let pkg_path = root_dir.join("package.json");
        let pkg_config = load_package_json(&pkg_path, options).unwrap_or_default();
        (root_dir, pkg_path, pkg_config, inline.source.clone(), true)
      } else {
        let mut candidates: Vec<PathBuf> = Vec::new();
        for candidate in [rc_dir.clone(), cwd_opt, Some(project_root.clone())]
          .into_iter()
          .flatten()
        {
          if !candidates
            .iter()
            .any(|existing| is_same_path(existing, &candidate))
          {
            candidates.push(candidate);
          }
        }

        let loaded: Vec<(PathBuf, PathBuf, Option<PackageJson>)> = candidates
          .into_iter()
          .map(|dir| {
            let pkg_path = dir.join("package.json");
            let pkg = load_package_json(&pkg_path, options);
            (dir, pkg_path, pkg)
          })
          .collect();

        let filtered: Vec<(PathBuf, PathBuf, Option<PackageJson>)> = loaded
          .into_iter()
          .filter(|(dir, _, pkg)| !is_own_or_node_modules_dir(dir, pkg.as_ref()))
          .collect();

        let chosen = filtered
          .iter()
          .find(|(_, _, pkg)| has_route_source(pkg.as_ref()))
          .or_else(|| filtered.iter().find(|(_, _, pkg)| pkg.is_some()))
          .or_else(|| filtered.first())
          .cloned();

        let (root_dir, pkg_path, pkg_config) = match chosen {
          Some((dir, path, pkg)) => (dir, path, pkg.unwrap_or_default()),
          None => {
            let dir = project_root;
            let path = dir.join("package.json");
            (dir, path, PackageJson::default())
          }
        };

        let source = pkg_config
          .plugin_config
          .as_ref()
          .and_then(|c| c.source.clone())
          .or_else(|| {
            pkg_config
              .source
              .as_ref()
              .and_then(|s| s.as_str().map(ToOwned::to_owned))
              .filter(|s| !is_routes_entry(s))
          });

        (root_dir, pkg_path, pkg_config, source, false)
      };

    let output_path = if let Some(ref out) = inline.output {
      let resolved = if rc_dir.is_some() {
        config.resolve_path(out)
      } else {
        normalize_lexical_path(&root_dir, out)
      };
      finalize_output_path(resolved)
    } else if let Some(out) = pkg_config
      .plugin_config
      .as_ref()
      .and_then(|c| c.output.as_deref())
    {
      resolve_output_path(&root_dir, out)
    } else {
      resolve_output_path(&root_dir, "routes.ts")
    };

    let pages = chosen_source.map(|pattern| {
      let (dir_prefix, sub_glob) = split_glob_dir_and_pattern(&pattern);
      let pages_dir = if source_from_rc && rc_dir.is_some() {
        config.resolve_path(&dir_prefix)
      } else {
        normalize_lexical_path(&root_dir, &dir_prefix)
      };
      ResolvedPagesGlob {
        pattern,
        pages_dir,
        sub_glob,
      }
    });

    Ok(ResolvedProjectConfig {
      root_dir,
      pkg_path,
      pages,
      output_path,
    })
  }

  fn virtual_module_path(&self) -> PathBuf {
    self
      .config
      .output_path
      .parent()
      .unwrap_or(&self.config.root_dir)
      .join(VIRTUAL_PRERENDER_MODULE_FILE)
  }

  fn execute_prerender(
    &self,
    bundle_graph: &BundleGraph,
    bundle_path: &Path,
    dist_dir: &Path,
    options: &Options,
  ) -> Result<(), Diagnostic> {
    let mut current_bundle_hashes: HashMap<PathBuf, (u64, u64)> = HashMap::new();
    let mut bundle_route_map: HashMap<PathBuf, Option<String>> = HashMap::new();
    let pages_dir = self.config.pages.as_ref().map(|p| p.pages_dir.as_path());

    for bundle in bundle_graph.bundles() {
      if let Some(dp) = bundle.dist_path() {
        if let Ok(bytes) = fs::read(&dp) {
          let is_server_js = bundle.asset_type() == "js"
            && is_server_environment(bundle.target().environment());
          let is_entry_bundle = is_same_path(&dp, bundle_path);

          let mapped_route = if is_server_js && !is_entry_bundle {
            pages_dir.and_then(|dir| {
              let entry_idx = bundle.main_entry_asset()?;
              let asset = bundle_graph.asset(entry_idx)?;
              let entry_path = asset.file_path();
              route_html_from_page_path(&entry_path, dir)
            })
          } else {
            None
          };

          bundle_route_map.insert(dp.clone(), mapped_route);
          current_bundle_hashes.insert(dp, (bytes.len() as u64, hash_bytes(&bytes)));
        }
      }
    }

    let only_routes = if let Ok(cache) = self.cache.lock() {
      let html_exists = dist_dir.join("index.html").exists();
      if html_exists && cache.last_bundle_hashes == current_bundle_hashes {
        return Ok(());
      }
      if html_exists && !cache.last_bundle_hashes.is_empty() {
        detect_incremental_routes(
          &cache.last_bundle_hashes,
          &current_bundle_hashes,
          &bundle_route_map,
        )
      } else {
        None
      }
    } else {
      None
    };

    let started = Instant::now();
    let is_dev = options.mode() == BuildMode::Development;

    let mut ran_in_worker = false;
    if is_dev {
      if let Some(worker_script) =
        find_prerender_worker(&self.config.root_dir, &options.project_root())
      {
        match run_prerender_in_worker(
          &worker_script,
          &self.config.root_dir,
          bundle_path,
          dist_dir,
          only_routes.as_deref(),
        ) {
          Ok(()) => {
            ran_in_worker = true;
          }
          Err(WorkerError::Unsupported) => {
            // Fall through to one-shot node process on older Node runtimes.
          }
          Err(WorkerError::Failed(msg)) => {
            return Err(Diagnostic::new(format!(
              "Static prerendering failed ({}):\n{}",
              bundle_path.display(),
              msg
            )));
          }
        }
      }
    }

    if !ran_in_worker {
      run_prerender_oneshot(
        &self.config.root_dir,
        bundle_path,
        dist_dir,
        only_routes.as_deref(),
        is_dev,
      )?;
    }

    if let Ok(mut cache) = self.cache.lock() {
      cache.last_bundle_hashes = current_bundle_hashes;
    }

    let elapsed = started.elapsed().as_secs_f64();
    let scope = match &only_routes {
      Some(routes) if routes.len() == 1 => "1 route".to_owned(),
      Some(routes) => format!("{} routes", routes.len()),
      None => "all routes".to_owned(),
    };
    options.log(
      LogLevel::Info,
      format!("✅ Static routes prerendered ({scope} in {elapsed:.2}s)."),
    );
    Ok(())
  }
}

impl Plugin for RscRouterPlugin {
  fn new(config: &Config, options: &Options) -> Result<Self, Diagnostic> {
    let resolved = Self::resolve_project_config(config, options)?;
    Ok(Self {
      config: resolved,
      cache: Mutex::new(RouteCache::default()),
    })
  }

  fn resolve(
    &self,
    _dep: &Dependency,
    specifier: &str,
    _pipeline: Option<&str>,
    _options: &Options,
  ) -> Result<ResolveResult, Diagnostic> {
    if specifier == VIRTUAL_PRERENDER_SPECIFIER {
      return Ok(ResolveResult::load(self.virtual_module_path()).with_tag(PRERENDER_ENTRY));
    }

    Ok(ResolveResult::None)
  }

  fn load(&self, asset: &mut Asset, options: &Options) -> Result<(), Diagnostic> {
    let Some(ref pages) = self.config.pages else {
      return Err(missing_source_diagnostic(&self.config.pkg_path));
    };

    // Register the pages directory with Parcel's watcher so adding/removing a page
    // invalidates only this virtual module.
    let _ = options.glob(pages.pages_dir.join("**/*"));

    let mut files = get_files_and_normalize_paths(pages).map_err(Diagnostic::new)?;
    files.sort();

    let route_tree = build_route_tree(&files).map_err(Diagnostic::new)?;
    let flat_pages = flatten_route_tree(&route_tree);
    let content = format_virtual_prerender_module(
      &flat_pages,
      &files,
      &pages.pages_dir,
      &asset.file_path(),
    );
    asset.set_content(content);
    Ok(())
  }

  fn transform(&self, asset: &mut Asset, _options: &Options) -> Result<(), Diagnostic> {
    if !is_server_environment(asset.target().environment()) {
      return Ok(());
    }

    let asset_path = asset.file_path();
    if !is_same_path(&asset_path, &self.config.output_path) {
      return Ok(());
    }

    if self.config.pages.is_none() {
      return Err(missing_source_diagnostic(&self.config.pkg_path));
    }

    // Keep routes.ts on disk as pure TypeScript and pull in the virtual prerender
    // module on the server target only. Adding/removing pages invalidates only
    // the virtual module via Resolver::load.
    let code = asset.content()?;
    asset.set_content(format!("{code}\nimport \"{VIRTUAL_PRERENDER_SPECIFIER}\";\n"));
    Ok(())
  }

  fn build_start(&self, options: &Options) -> Result<(), Diagnostic> {
    let Some(ref pages) = self.config.pages else {
      return Err(missing_source_diagnostic(&self.config.pkg_path));
    };

    let mut cache = self
      .cache
      .lock()
      .map_err(|_| Diagnostic::new("Failed to acquire route cache lock"))?;

    generate_routes_native(
      pages,
      &self.config.output_path,
      &mut cache,
      |message| options.log(LogLevel::Info, message),
    )
    .map_err(Diagnostic::new)
  }

  fn build_success(&self, event: &BuildSuccess, options: &Options) -> Result<(), Diagnostic> {
    let tagged_assets: HashSet<u32> = event
      .bundle_graph
      .assets_tagged(PRERENDER_ENTRY)
      .map(|a| a.index())
      .collect();

    let candidate_bundle = if !tagged_assets.is_empty() {
      event.bundle_graph.bundles().find_map(|bundle| {
        let is_server_js = bundle.asset_type() == "js"
          && is_server_environment(bundle.target().environment());
        if !is_server_js {
          return None;
        }
        let contains_tagged = bundle.assets().any(|idx| tagged_assets.contains(&idx));
        if contains_tagged {
          let dist_path = bundle.dist_path()?;
          Some((dist_path, bundle.target().dist_dir()))
        } else {
          None
        }
      })
    } else {
      // Fallback for legacy configs without the virtual module resolver.
      event.bundle_graph.bundles().find_map(|bundle| {
        let is_server_js = bundle.asset_type() == "js"
          && is_server_environment(bundle.target().environment());
        if !is_server_js {
          return None;
        }
        let dist_path = bundle.dist_path()?;
        let bytes = fs::read(&dist_path).ok()?;
        std::str::from_utf8(&bytes)
          .ok()?
          .contains("PARCEL_RSC_PRERENDER")
          .then(|| (dist_path, bundle.target().dist_dir()))
      })
    };

    let Some((bundle_path, dist_dir)) = candidate_bundle else {
      return Ok(());
    };

    self.execute_prerender(&event.bundle_graph, &bundle_path, &dist_dir, options)
  }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkerRequest<'a> {
  bundle_path: &'a str,
  out_dir: &'a str,
  #[serde(skip_serializing_if = "Option::is_none")]
  only_routes: Option<&'a [String]>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkerResponse {
  ok: bool,
  error: Option<String>,
  #[serde(default)]
  rss_bytes: u64,
  #[serde(default)]
  run_count: u64,
}

enum WorkerError {
  Unsupported,
  Failed(String),
}

struct PrerenderWorker {
  key: (PathBuf, PathBuf),
  child: Child,
  stdin: ChildStdin,
  stdout: BufReader<ChildStdout>,
}

impl PrerenderWorker {
  fn spawn(worker_script: &Path, root_dir: &Path) -> Result<Self, String> {
    let mut child = Command::new("node")
      .arg("--stack-trace-limit=1")
      .arg(worker_script)
      .current_dir(root_dir)
      .stdin(Stdio::piped())
      .stdout(Stdio::piped())
      .stderr(Stdio::inherit())
      .spawn()
      .map_err(|err| format!("Failed to spawn prerender worker: {err}"))?;

    let stdin = child
      .stdin
      .take()
      .ok_or_else(|| "Failed to open stdin for prerender worker".to_owned())?;
    let stdout = child
      .stdout
      .take()
      .ok_or_else(|| "Failed to open stdout for prerender worker".to_owned())?;

    Ok(Self {
      key: (worker_script.to_path_buf(), root_dir.to_path_buf()),
      child,
      stdin,
      stdout: BufReader::new(stdout),
    })
  }

  fn run(
    &mut self,
    bundle_path: &Path,
    dist_dir: &Path,
    only_routes: Option<&[String]>,
  ) -> Result<WorkerResponse, WorkerError> {
    let bundle_str = bundle_path.to_string_lossy();
    let dist_str = dist_dir.to_string_lossy();
    let req = WorkerRequest {
      bundle_path: &bundle_str,
      out_dir: &dist_str,
      only_routes,
    };
    let payload = serde_json::to_string(&req)
      .map_err(|err| WorkerError::Failed(format!("Failed to serialize worker request: {err}")))?;

    self
      .stdin
      .write_all(payload.as_bytes())
      .and_then(|_| self.stdin.write_all(b"\n"))
      .and_then(|_| self.stdin.flush())
      .map_err(|err| WorkerError::Failed(format!("Failed to write to prerender worker: {err}")))?;

    let mut line = String::new();
    loop {
      line.clear();
      let bytes = self
        .stdout
        .read_line(&mut line)
        .map_err(|err| WorkerError::Failed(format!("Failed to read prerender worker: {err}")))?;

      if bytes == 0 {
        let exit_code = self.child.wait().ok().and_then(|s| s.code());
        if exit_code == Some(2) {
          return Err(WorkerError::Unsupported);
        }
        return Err(WorkerError::Failed(
          "Prerender worker exited unexpectedly".to_owned(),
        ));
      }

      let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
      if let Some(json_str) = trimmed.strip_prefix(WORKER_IPC_PREFIX) {
        return serde_json::from_str::<WorkerResponse>(json_str)
          .map_err(|err| WorkerError::Failed(format!("Invalid worker response: {err}")));
      }
    }
  }
}

impl Drop for PrerenderWorker {
  fn drop(&mut self) {
    let _ = self.child.kill();
    let _ = self.child.wait();
  }
}

/// Set once the worker reports that `module.registerHooks` is unavailable, so we stop respawning it.
static WORKER_UNSUPPORTED: AtomicBool = AtomicBool::new(false);

static DEV_PRERENDER_WORKER: LazyLock<Mutex<Option<PrerenderWorker>>> =
  LazyLock::new(|| Mutex::new(None));

fn run_prerender_in_worker(
  worker_script: &Path,
  root_dir: &Path,
  bundle_path: &Path,
  dist_dir: &Path,
  only_routes: Option<&[String]>,
) -> Result<(), WorkerError> {
  if WORKER_UNSUPPORTED.load(Ordering::Relaxed) {
    return Err(WorkerError::Unsupported);
  }

  let mut guard = DEV_PRERENDER_WORKER
    .lock()
    .map_err(|_| WorkerError::Failed("Failed to acquire prerender worker lock".to_owned()))?;

  let key = (worker_script.to_path_buf(), root_dir.to_path_buf());
  if guard.as_ref().is_some_and(|w| w.key != key) {
    *guard = None;
  }

  for attempt in 0..2 {
    if guard.is_none() {
      let spawned = PrerenderWorker::spawn(worker_script, root_dir).map_err(WorkerError::Failed)?;
      *guard = Some(spawned);
    }

    if let Some(worker) = guard.as_mut() {
      match worker.run(bundle_path, dist_dir, only_routes) {
        Ok(res) => {
          if res.run_count >= WORKER_MAX_RUNS || res.rss_bytes >= WORKER_MAX_RSS_BYTES {
            *guard = None;
          }
          if res.ok {
            return Ok(());
          }
          return Err(WorkerError::Failed(
            res.error.unwrap_or_else(|| "Unknown prerender error".to_owned()),
          ));
        }
        Err(WorkerError::Unsupported) => {
          *guard = None;
          WORKER_UNSUPPORTED.store(true, Ordering::Relaxed);
          return Err(WorkerError::Unsupported);
        }
        Err(err) => {
          *guard = None;
          if attempt == 1 {
            return Err(err);
          }
        }
      }
    }
  }

  Err(WorkerError::Failed(
    "Prerender worker failed after retry".to_owned(),
  ))
}

fn run_prerender_oneshot(
  root_dir: &Path,
  bundle_path: &Path,
  dist_dir: &Path,
  only_routes: Option<&[String]>,
  is_dev: bool,
) -> Result<(), Diagnostic> {
  let mut cmd = Command::new("node");
  if is_dev {
    cmd.arg("--stack-trace-limit=1");
  } else {
    cmd.arg("--enable-source-maps");
  }
  cmd
    .arg(bundle_path)
    .env("PARCEL_RSC_PRERENDER", "1")
    .env("PARCEL_RSC_OUT_DIR", dist_dir)
    .current_dir(root_dir);

  if let Some(routes) = only_routes {
    if let Ok(json) = serde_json::to_string(routes) {
      cmd.env("PARCEL_RSC_ONLY_ROUTES", json);
    }
  }

  let output = cmd
    .output()
    .map_err(|err| Diagnostic::new(format!("Failed to execute node for prerendering: {err}")))?;

  if !output.status.success() {
    let stderr = String::from_utf8_lossy(&output.stderr);
    let stdout = String::from_utf8_lossy(&output.stdout);
    return Err(Diagnostic::new(format!(
      "Static prerendering failed ({}):\n{}{}",
      bundle_path.display(),
      stdout,
      stderr
    )));
  }

  Ok(())
}

fn find_prerender_worker(root_dir: &Path, project_root: &Path) -> Option<PathBuf> {
  let rel = Path::new("node_modules/@renr/parcel-plugin-rsc-router/dist/esm/prerender-worker.mjs");
  for ancestor in root_dir.ancestors() {
    let candidate = ancestor.join(rel);
    if candidate.is_file() {
      return Some(candidate);
    }
  }
  for ancestor in project_root.ancestors() {
    let candidate = ancestor.join(rel);
    if candidate.is_file() {
      return Some(candidate);
    }
  }
  let workspace_candidate =
    project_root.join("packages/parcel-plugin-rsc-router/dist/esm/prerender-worker.mjs");
  if workspace_candidate.is_file() {
    return Some(workspace_candidate);
  }
  None
}

fn route_html_from_page_path(entry_path: &Path, pages_dir: &Path) -> Option<String> {
  let rel_str = if let Ok(rel) = entry_path.strip_prefix(pages_dir) {
    normalize_path_to_posix(&rel.to_string_lossy())
  } else {
    let c_entry = fs::canonicalize(entry_path).ok()?;
    let c_dir = fs::canonicalize(pages_dir).ok()?;
    let c_rel = c_entry.strip_prefix(&c_dir).ok()?;
    normalize_path_to_posix(&c_rel.to_string_lossy())
  };

  if !is_allowed_file(&rel_str) {
    return None;
  }

  Some(convert_file_path_to_type(&rel_str, "html"))
}

fn detect_incremental_routes(
  previous: &HashMap<PathBuf, (u64, u64)>,
  current: &HashMap<PathBuf, (u64, u64)>,
  bundle_route_map: &HashMap<PathBuf, Option<String>>,
) -> Option<Vec<String>> {
  // If any bundle was removed, fall back to a full prerender.
  if previous.keys().any(|k| !current.contains_key(k)) {
    return None;
  }

  let mut changed_routes: Vec<String> = Vec::new();
  let mut seen: HashSet<String> = HashSet::new();

  for (path, hash) in current {
    if previous.get(path) == Some(hash) {
      continue;
    }

    // If any changed bundle is not a single-page server bundle, fall back to full prerender.
    let route_html = bundle_route_map.get(path)?.as_ref()?;
    if seen.insert(route_html.clone()) {
      changed_routes.push(route_html.clone());
    }
  }

  if changed_routes.is_empty() {
    None
  } else {
    changed_routes.sort();
    Some(changed_routes)
  }
}

register_plugin!(RscRouterPlugin);

fn missing_source_diagnostic(pkg_path: &Path) -> Diagnostic {
  let mut frame = CodeFrame::file(pkg_path)
    .with_code(
      "{\n  \"@renr/parcel-plugin-rsc-router\": {\n    \"source\": \"src/pages/**/*.{tsx,mdx}\",\n    \"output\": \"routes.ts\"\n  }\n}",
    )
    .with_highlight(
      CodeHighlight::at(2, 3)
        .to(5, 4)
        .with_message("Add a source glob to generate routes for your pages."),
    );
  frame.language = Some("json".to_owned());

  Diagnostic::new(
    "No route source found in .parcelrc or package.json.\nNOTE: Configure \"source\" in .parcelrc under @renr/parcel-plugin-rsc-router or in package.json.",
  )
  .with_code_frame(frame)
  .with_hint(
    "Add a source glob (e.g. \"src/pages/**/*.{tsx,mdx}\") to your @renr/parcel-plugin-rsc-router config in .parcelrc or package.json.",
  )
  .with_documentation_url("https://v3.parceljs.org/recipes/rsc/")
}

fn is_own_or_node_modules_dir(dir: &Path, pkg: Option<&PackageJson>) -> bool {
  if dir
    .components()
    .any(|c| c == Component::Normal("node_modules".as_ref()))
  {
    return true;
  }
  matches!(
    pkg.and_then(|p| p.name.as_deref()),
    Some(PACKAGE_NAME) | Some(CONFIG_PACKAGE_NAME)
  )
}

fn is_routes_entry(source: &str) -> bool {
  source == "routes.ts" || source.ends_with("/routes.ts") || source.ends_with("\\routes.ts")
}

fn has_route_source(pkg: Option<&PackageJson>) -> bool {
  let Some(pkg) = pkg else {
    return false;
  };
  pkg
    .plugin_config
    .as_ref()
    .and_then(|c| c.source.as_ref())
    .is_some()
    || pkg
      .source
      .as_ref()
      .and_then(|s| s.as_str())
      .is_some_and(|s| !is_routes_entry(s))
}

fn load_package_json(path: &Path, options: &Options) -> Option<PackageJson> {
  let content = options.read_to_string(path).ok()?;
  serde_json::from_str(&content).ok()
}

fn generate_routes_native<F>(
  pages: &ResolvedPagesGlob,
  routes_output_path: &Path,
  cache: &mut RouteCache,
  mut log: F,
) -> Result<(), String>
where
  F: FnMut(&str),
{
  if !pages.pages_dir.exists() {
    return Err(format!(
      "Pages directory \"{}\" does not exist.",
      pages.pages_dir.display()
    ));
  }

  let mut files = get_files_and_normalize_paths(pages)?;
  files.sort();

  // Route definitions depend only on the set of page paths, not their file contents or mtimes.
  if files == cache.page_paths && routes_output_path.exists() {
    return Ok(());
  }

  let route_tree = build_route_tree(&files)?;
  let flat_pages = flatten_route_tree(&route_tree);
  let formatted = format_routes_file(&flat_pages, &route_tree)?;

  write_generated_file(routes_output_path, &formatted, &mut log, flat_pages.len())?;
  cache.page_paths = files;

  Ok(())
}

fn write_generated_file<F>(
  routes_type_path: &Path,
  formatted: &str,
  log: &mut F,
  page_count: usize,
) -> Result<(), String>
where
  F: FnMut(&str),
{
  if let Some(output_dir) = routes_type_path.parent() {
    if !output_dir.exists() {
      fs::create_dir_all(output_dir).map_err(|e| e.to_string())?;
    }
  }

  let auto_generated_string = format!("// This file is auto-generated by {PACKAGE_NAME}.");
  let legacy_auto_generated_string =
    format!("// This file is auto-generated by {LEGACY_PACKAGE_NAME}.");

  let old_content = if routes_type_path.exists() {
    let content = fs::read_to_string(routes_type_path).map_err(|e| e.to_string())?;
    if !content.contains(&auto_generated_string) && !content.contains(&legacy_auto_generated_string)
    {
      return Err(format!(
        "Cannot overwrite existing routes file at \"{}\" because it was not generated by {PACKAGE_NAME}. \n Please remove the file and try again.",
        routes_type_path.display()
      ));
    }
    Some(content)
  } else {
    None
  };

  if old_content.as_deref() == Some(formatted) {
    let file_name = routes_type_path
      .file_name()
      .and_then(|n| n.to_str())
      .unwrap_or("routes.ts");
    log(&format!("✅ {file_name} is up to date."));
    return Ok(());
  }

  fs::write(routes_type_path, formatted).map_err(|e| e.to_string())?;

  log(&format!(
    "✅ Routes generated at {} ({} pages)",
    normalize_path_to_posix(&routes_type_path.to_string_lossy()),
    page_count
  ));

  Ok(())
}

fn is_server_environment(env: Environment) -> bool {
  matches!(
    env,
    Environment::Node
      | Environment::Bun
      | Environment::Deno
      | Environment::Workerd
      | Environment::ReactServer
  )
}

pub fn format_virtual_prerender_module(
  pages: &[GeneratedRouteData],
  files: &[String],
  pages_dir: &Path,
  virtual_module_path: &Path,
) -> String {
  let flat_routes_items: Vec<String> = pages
    .iter()
    .map(|page| format!("{},", format_route_data_ts(page, 2)))
    .collect();
  let flat_routes_ts = format!("const flatRoutes = [\n{}\n];\n\n", flat_routes_items.join("\n"));
  let footer = format_routes_server_footer(files, pages_dir, virtual_module_path);
  format!("{flat_routes_ts}{footer}")
}

pub fn format_routes_server_footer(
  files: &[String],
  pages_dir: &Path,
  routes_file_path: &Path,
) -> String {
  let host_dir = routes_file_path.parent().unwrap_or_else(|| Path::new("."));

  let mut entries = Vec::new();

  for file in files {
    let page_abs = pages_dir.join(file);
    let is_ts_or_js = [".tsx", ".ts", ".jsx", ".js"]
      .iter()
      .any(|ext| file.ends_with(ext));
    let spec = relative_import_specifier(host_dir, &page_abs, is_ts_or_js);
    let html_key = convert_file_path_to_type(file, "html");
    entries.push(format!(
      "    import(\"{spec}\").then((m) => [\"{html_key}\", m]),"
    ));
  }

  format!(
    "import {{ prerenderStaticSite as __prerenderStaticSite }} from \"{ROUTER_PACKAGE_NAME}/prerender\";\n\nasync function __parcelRscPrerender(opts = {{}}) {{\n  const __pageEntries = await Promise.all([\n{}\n  ]);\n  await __prerenderStaticSite({{\n    routes: flatRoutes,\n    pages: Object.fromEntries(__pageEntries),\n    ...opts,\n  }});\n}}\n\nReflect.set(globalThis, \"__PARCEL_RSC_PRERENDER_FN__\", __parcelRscPrerender);\n\nif (\n  typeof process !== \"undefined\" &&\n  process.env?.PARCEL_RSC_PRERENDER === \"1\" &&\n  !Reflect.get(globalThis, \"__PARCEL_RSC_PRERENDERED__\")\n) {{\n  Reflect.set(globalThis, \"__PARCEL_RSC_PRERENDERED__\", true);\n  __parcelRscPrerender()\n    .then(() => process.exit(0))\n    .catch((err) => {{\n      console.error(err);\n      process.exit(1);\n    }});\n}}\n",
    entries.join("\n")
  )
}

fn relative_import_specifier(from_dir: &Path, to_file: &Path, replace_ts_with_js: bool) -> String {
  let rel = diff_paths(to_file, from_dir).unwrap_or_else(|| to_file.to_path_buf());
  let mut rel_str = normalize_path_to_posix(&rel.to_string_lossy());
  if replace_ts_with_js {
    for ext in [".tsx", ".ts", ".jsx"] {
      if let Some(stripped) = rel_str.strip_suffix(ext) {
        rel_str = format!("{stripped}.js");
        break;
      }
    }
  }
  if !rel_str.starts_with("./") && !rel_str.starts_with("../") {
    format!("./{rel_str}")
  } else {
    rel_str
  }
}

fn diff_paths(path: &Path, base: &Path) -> Option<PathBuf> {
  let mut ita = path.components();
  let mut itb = base.components();
  let mut comps: Vec<Component> = vec![];
  loop {
    match (ita.next(), itb.next()) {
      (None, None) => break,
      (Some(a), None) => {
        comps.push(a);
        comps.extend(ita.by_ref());
        break;
      }
      (None, _) => comps.push(Component::ParentDir),
      (Some(a), Some(b)) if comps.is_empty() && a == b => (),
      (Some(a), Some(Component::CurDir)) => comps.push(a),
      (Some(_), Some(Component::ParentDir)) => return None,
      (Some(a), Some(_)) => {
        comps.push(Component::ParentDir);
        for _ in itb {
          comps.push(Component::ParentDir);
        }
        comps.push(a);
        comps.extend(ita.by_ref());
        break;
      }
    }
  }
  Some(comps.iter().map(|c| c.as_os_str()).collect())
}

fn normalize_lexical_path(base: &Path, path: impl AsRef<Path>) -> PathBuf {
  let joined = base.join(path);
  let mut resolved = PathBuf::new();
  for component in joined.components() {
    match component {
      Component::CurDir => {}
      Component::ParentDir => match resolved.file_name() {
        Some(_) => {
          resolved.pop();
        }
        None if resolved.has_root() => {}
        None => resolved.push(component),
      },
      component => resolved.push(component),
    }
  }
  resolved
}

fn hash_bytes(bytes: &[u8]) -> u64 {
  let mut hasher = DefaultHasher::new();
  bytes.hash(&mut hasher);
  hasher.finish()
}

pub fn build_route_tree(file_paths: &[String]) -> Result<GeneratedRouteNode, String> {
  let mut root_node = GeneratedRouteNode {
    path: "/".to_owned(),
    slug: "index".to_owned(),
    html: "/index.html".to_owned(),
    rsc: "/index.rsc".to_owned(),
    children: Vec::new(),
  };

  let mut found_root = false;
  let mut nodes = Vec::new();

  for file_path in file_paths {
    if let Some(ch) = file_path.chars().find(|c| DISALLOWED_CHARS.contains(c)) {
      return Err(format!(
        "File path \"{file_path}\" contains unsupported character: \"{ch}\"."
      ));
    }

    if remove_extension(file_path) == "index" {
      found_root = true;
      continue;
    }

    nodes.push(create_route_node(file_path));
  }

  if !found_root {
    return Err(
      "No root file found. Please ensure there is an index file in the pages directory root."
        .to_owned(),
    );
  }

  nodes.sort_by_key(|node| node.path.split('/').count());

  for node in nodes {
    insert_into_best_parent(&mut root_node, node);
  }

  Ok(root_node)
}

fn find_best_parent_path(current: &GeneratedRouteNode, node_path: &str, best_path: &mut String) {
  let is_potential = if current.path == "/" {
    node_path != "/"
  } else {
    node_path.starts_with(&format!("{}/", current.path))
  };

  if is_potential && node_path != current.path && current.path.len() > best_path.len() {
    *best_path = current.path.clone();
  }

  for child in &current.children {
    find_best_parent_path(child, node_path, best_path);
  }
}

fn insert_under_path(
  current: &mut GeneratedRouteNode,
  target_parent_path: &str,
  node: GeneratedRouteNode,
) -> bool {
  if current.path == target_parent_path {
    current.children.push(node);
    current.children.sort_by(|a, b| a.path.cmp(&b.path));
    return true;
  }

  for child in &mut current.children {
    if insert_under_path(child, target_parent_path, node.clone()) {
      return true;
    }
  }

  false
}

fn insert_into_best_parent(root_node: &mut GeneratedRouteNode, node: GeneratedRouteNode) {
  let mut best_path = "/".to_owned();
  find_best_parent_path(root_node, &node.path, &mut best_path);
  insert_under_path(root_node, &best_path, node);
}

fn create_route_node(file_path: &str) -> GeneratedRouteNode {
  let path = normalize_index(&remove_extension(file_path));
  let slug = path
    .split('/')
    .next_back()
    .filter(|s| !s.is_empty())
    .unwrap_or("index")
    .to_owned();

  GeneratedRouteNode {
    path: format!("/{path}"),
    slug,
    html: convert_file_path_to_type(file_path, "html"),
    rsc: convert_file_path_to_type(file_path, "rsc"),
    children: Vec::new(),
  }
}

fn normalize_index(file_path: &str) -> String {
  file_path
    .strip_suffix("/index")
    .unwrap_or(file_path)
    .to_owned()
}

pub fn flatten_route_tree(node: &GeneratedRouteNode) -> Vec<GeneratedRouteData> {
  let mut pages = Vec::new();

  if !node.rsc.is_empty() && !node.html.is_empty() {
    pages.push(GeneratedRouteData {
      path: node.path.clone(),
      slug: node.slug.clone(),
      rsc: node.rsc.clone(),
      html: node.html.clone(),
    });
  }

  for child in &node.children {
    pages.extend(flatten_route_tree(child));
  }

  pages
}

fn finalize_output_path(resolved: PathBuf) -> PathBuf {
  if (resolved.exists() && resolved.is_dir()) || resolved.extension().is_none() {
    return resolved.join("routes.ts");
  }
  resolved
}

pub fn resolve_output_path(root_dir: &Path, output_path: &str) -> PathBuf {
  finalize_output_path(normalize_lexical_path(root_dir, output_path))
}

fn is_same_path(a: &Path, b: &Path) -> bool {
  if a == b {
    return true;
  }
  match (fs::canonicalize(a), fs::canonicalize(b)) {
    (Ok(ca), Ok(cb)) => ca == cb,
    _ => false,
  }
}

fn get_files_and_normalize_paths(pages: &ResolvedPagesGlob) -> Result<Vec<String>, String> {
  let glob = Glob::new(&pages.sub_glob).map_err(|e| e.to_string())?;

  let mut files = Vec::new();
  for entry in glob.walk(&pages.pages_dir) {
    let entry = entry.map_err(|e| e.to_string())?;
    let path = entry.path();
    if path.is_file() && is_allowed_file(&path.to_string_lossy()) {
      if let Ok(rel) = path.strip_prefix(&pages.pages_dir) {
        files.push(normalize_path_to_posix(&rel.to_string_lossy()));
      }
    }
  }

  if files.is_empty() {
    return Err(format!(
      "No page files found matching pattern \"{}\" in directory \"{}\"",
      pages.pattern,
      pages.pages_dir.display()
    ));
  }

  Ok(files)
}

pub fn split_glob_dir_and_pattern(pattern: &str) -> (String, String) {
  let magic_chars = ['*', '?', '{', '['];
  let magic_idx = pattern
    .char_indices()
    .find(|&(_, ch)| magic_chars.contains(&ch))
    .map(|(idx, _)| idx)
    .unwrap_or(pattern.len());
  let prefix = &pattern[..magic_idx];
  if let Some(sep_idx) = prefix.rfind(['/', '\\']) {
    let dir = if sep_idx == 0 {
      prefix[..1].to_owned()
    } else {
      prefix[..sep_idx].to_owned()
    };
    let sub = normalize_ext_glob(&normalize_path_to_posix(&pattern[sep_idx + 1..]));
    (dir, sub)
  } else {
    (
      String::new(),
      normalize_ext_glob(&normalize_path_to_posix(pattern)),
    )
  }
}

fn normalize_ext_glob(pattern: &str) -> String {
  if let Some(start) = pattern.find(".(") {
    if let Some(end_offset) = pattern[start + 2..].find(')') {
      let end = start + 2 + end_offset;
      let inner = &pattern[start + 2..end].replace('|', ",");
      return format!("{}.{{{}}}{}", &pattern[..start], inner, &pattern[end + 1..]);
    }
  }
  pattern.to_owned()
}

fn normalize_path_to_posix(file_path: &str) -> String {
  file_path.replace('\\', "/")
}

fn format_route_data_ts(page: &GeneratedRouteData, indent: usize) -> String {
  let pad = " ".repeat(indent);
  let inner = " ".repeat(indent + 2);
  format!(
    "{pad}{{\n{inner}path: {:?},\n{inner}slug: {:?},\n{inner}rsc: {:?},\n{inner}html: {:?},\n{pad}}}",
    page.path, page.slug, page.rsc, page.html
  )
}

fn format_route_node_ts(node: &GeneratedRouteNode, indent: usize) -> String {
  let pad = " ".repeat(indent);
  let inner = " ".repeat(indent + 2);
  let children_str = if node.children.is_empty() {
    "[]".to_owned()
  } else {
    let items: Vec<String> = node
      .children
      .iter()
      .map(|child| format!("{},", format_route_node_ts(child, indent + 4)))
      .collect();
    format!("[\n{}\n{inner}]", items.join("\n"))
  };
  format!(
    "{pad}{{\n{inner}path: {:?},\n{inner}slug: {:?},\n{inner}html: {:?},\n{inner}rsc: {:?},\n{inner}children: {children_str},\n{pad}}}",
    node.path, node.slug, node.html, node.rsc
  )
}

fn format_routes_file(
  pages: &[GeneratedRouteData],
  route_tree: &GeneratedRouteNode,
) -> Result<String, String> {
  let mut routes_interface = Vec::new();
  for page in pages {
    let single_line = format!(
      "      \"{}\": {{ slug: \"{}\"; path: \"{}\"; rsc: \"{}\"; html: \"{}\" }};",
      page.path, page.slug, page.path, page.rsc, page.html
    );
    if single_line.len() <= 80 {
      routes_interface.push(single_line);
    } else {
      routes_interface.push(format!(
        "      \"{}\": {{\n        slug: \"{}\";\n        path: \"{}\";\n        rsc: \"{}\";\n        html: \"{}\";\n      }};",
        page.path, page.slug, page.path, page.rsc, page.html
      ));
    }
  }

  let flat_routes_items: Vec<String> = pages
    .iter()
    .map(|page| format!("{},", format_route_data_ts(page, 2)))
    .collect();
  let flat_routes_ts = format!("[\n{}\n]", flat_routes_items.join("\n"));

  let route_tree_ts = format_route_node_ts(route_tree, 0);

  let routes_by_page_items: Vec<String> = pages
    .iter()
    .map(|page| {
      format!(
        "  {:?}: {{\n    path: {:?},\n    slug: {:?},\n    rsc: {:?},\n    html: {:?},\n  }},",
        page.html, page.path, page.slug, page.rsc, page.html
      )
    })
    .collect();
  let routes_by_page_ts = format!("{{\n{}\n}}", routes_by_page_items.join("\n"));

  Ok(format!(
    "/* eslint-disable */\n\n// This file is auto-generated by {PACKAGE_NAME}.\n// Do not edit it manually.\n// You should also exclude it from your linting/formatting rules.\n\nimport type {{\n  App,\n  Page,\n  PageProps,\n  RouteData,\n  RouteHtml,\n  RouteNode,\n  RoutePath,\n}} from \"{ROUTER_PACKAGE_NAME}\";\n\nexport type {{ Page, PageProps, RouteHtml, RoutePath }};\n\ndeclare module \"{ROUTER_PACKAGE_NAME}\" {{\n  namespace App {{\n    interface Routes {{\n{}\n    }}\n  }}\n}}\n\nexport const flatRoutes = {} as const satisfies RouteData[];\n\nexport const routeTree = {} as const satisfies RouteNode;\n\n// lookup routes by PageProps url\nexport const routesByPage = {} satisfies {{\n  [Key in keyof App.Routes as App.Routes[Key][\"html\"]]: App.Routes[Key];\n}};\n",
    routes_interface.join("\n"),
    flat_routes_ts,
    route_tree_ts,
    routes_by_page_ts
  ))
}

fn convert_file_path_to_type(file_name: &str, file_type_to: &str) -> String {
  format!("/{}.{}", remove_extension(file_name), file_type_to)
}

fn is_allowed_file(file: &str) -> bool {
  ALLOWED_EXTENSIONS.iter().any(|ext| file.ends_with(ext))
}

pub fn remove_extension(file: &str) -> String {
  for ext in ALLOWED_EXTENSIONS {
    if let Some(stripped) = file.strip_suffix(ext) {
      return stripped.to_owned();
    }
  }
  file.to_owned()
}

#[cfg(test)]
mod tests {
  use super::*;

  fn sample_files() -> Vec<String> {
    vec![
      "one/two/web-development.md".to_owned(),
      "blog/2024-03-21-test.mdx".to_owned(),
      "index.tsx".to_owned(),
      "about.tsx".to_owned(),
      "one/page/two.md".to_owned(),
      "one/page.tsx".to_owned(),
      "blog/2024-01-01-test.mdx".to_owned(),
      "blog/index.js".to_owned(),
    ]
  }

  #[test]
  fn test_remove_extension() {
    assert_eq!(remove_extension("index.tsx"), "index");
    assert_eq!(remove_extension("blog/slug.tsx"), "blog/slug");
  }

  #[test]
  fn test_build_route_tree_and_flatten() {
    let files = sample_files();
    let tree = build_route_tree(&files).expect("route tree");
    assert_eq!(tree.path, "/");
    assert_eq!(tree.children.len(), 4);

    let flat = flatten_route_tree(&tree);
    assert_eq!(flat.len(), 8);
    assert_eq!(flat[0].path, "/");
    assert_eq!(flat[1].path, "/about");
    assert_eq!(flat[2].path, "/blog");
    assert_eq!(flat[3].path, "/blog/2024-01-01-test");
    assert_eq!(flat[4].path, "/blog/2024-03-21-test");
    assert_eq!(flat[5].path, "/one/page");
    assert_eq!(flat[6].path, "/one/page/two");
    assert_eq!(flat[7].path, "/one/two/web-development");
  }

  #[test]
  fn test_resolve_output_path() {
    let root = Path::new("/project/root");
    assert_eq!(
      resolve_output_path(root, "routes.ts"),
      root.join("routes.ts")
    );
    assert_eq!(
      resolve_output_path(root, "apps/my-app/src/routes.ts"),
      root.join("apps/my-app/src/routes.ts")
    );
    assert_eq!(
      resolve_output_path(root, "apps/my-app/src"),
      root.join("apps/my-app/src/routes.ts")
    );
    assert_eq!(
      resolve_output_path(root, "./src/routes.ts"),
      root.join("src/routes.ts")
    );
  }

  #[test]
  fn test_split_glob_dir_and_pattern() {
    assert_eq!(
      split_glob_dir_and_pattern("src/pages/**/*.{tsx,mdx}"),
      ("src/pages".to_owned(), "**/*.{tsx,mdx}".to_owned())
    );
    assert_eq!(
      split_glob_dir_and_pattern("./src/pages/**/*.{tsx,mdx}"),
      ("./src/pages".to_owned(), "**/*.{tsx,mdx}".to_owned())
    );
    assert_eq!(
      split_glob_dir_and_pattern("../pages/**/*.tsx"),
      ("../pages".to_owned(), "**/*.tsx".to_owned())
    );
    assert_eq!(
      split_glob_dir_and_pattern("src/pages/**/*.(js|jsx|ts|tsx|md|mdx)"),
      (
        "src/pages".to_owned(),
        "**/*.{js,jsx,ts,tsx,md,mdx}".to_owned()
      )
    );
    assert_eq!(
      split_glob_dir_and_pattern("*.tsx"),
      (String::new(), "*.tsx".to_owned())
    );
  }

  #[test]
  fn test_is_routes_entry() {
    assert!(is_routes_entry("routes.ts"));
    assert!(is_routes_entry("./routes.ts"));
    assert!(is_routes_entry("src/routes.ts"));
    assert!(is_routes_entry("src\\routes.ts"));
    assert!(!is_routes_entry("src/pages/**/*.{tsx,mdx}"));
    assert!(!is_routes_entry("my-routes.ts"));
  }

  #[test]
  fn test_is_own_or_node_modules_dir() {
    assert!(is_own_or_node_modules_dir(
      Path::new("/project/node_modules/@renr/parcel-config-rsc-router"),
      None
    ));
    let cfg_pkg = PackageJson {
      name: Some(CONFIG_PACKAGE_NAME.to_owned()),
      ..Default::default()
    };
    assert!(is_own_or_node_modules_dir(
      Path::new("/repo/packages/parcel-config-rsc-router"),
      Some(&cfg_pkg)
    ));
    let plugin_pkg = PackageJson {
      name: Some(PACKAGE_NAME.to_owned()),
      ..Default::default()
    };
    assert!(is_own_or_node_modules_dir(
      Path::new("/repo/packages/parcel-plugin-rsc-router"),
      Some(&plugin_pkg)
    ));
    let app_pkg = PackageJson {
      name: Some("my-static-site".to_owned()),
      ..Default::default()
    };
    assert!(!is_own_or_node_modules_dir(
      Path::new("/repo/apps/my-static-site"),
      Some(&app_pkg)
    ));
  }

  #[test]
  fn test_format_routes_server_footer() {
    let root = Path::new("/project");
    let pages_dir = root.join("src/pages");
    let routes_path = root.join("routes.ts");
    let files = vec!["index.tsx".to_owned(), "mdx-page.mdx".to_owned()];

    let content = format_routes_server_footer(&files, &pages_dir, &routes_path);
    assert!(content.contains(
      "import { prerenderStaticSite as __prerenderStaticSite } from \"@renr/parcel-rsc-router/prerender\";"
    ));
    assert!(!content.contains("await import(\"../../routes.js\")"));
    assert!(!content.contains("as Record<"));
    assert!(content.contains("async function __parcelRscPrerender(opts = {})"));
    assert!(content.contains(
      "Reflect.set(globalThis, \"__PARCEL_RSC_PRERENDER_FN__\", __parcelRscPrerender);"
    ));
    assert!(content.contains("Reflect.get(globalThis, \"__PARCEL_RSC_PRERENDERED__\")"));
    assert!(content.contains("await Promise.all(["));
    assert!(content.contains("import(\"./src/pages/index.js\").then((m) => [\"/index.html\", m]),"));
    assert!(content.contains(
      "import(\"./src/pages/mdx-page.mdx\").then((m) => [\"/mdx-page.html\", m]),"
    ));
    assert!(content.contains("pages: Object.fromEntries(__pageEntries),"));
    assert!(content.contains("...opts,"));
  }

  #[test]
  fn test_route_html_from_page_path() {
    let pages_dir = Path::new("/project/src/pages");
    assert_eq!(
      route_html_from_page_path(Path::new("/project/src/pages/index.tsx"), pages_dir),
      Some("/index.html".to_owned())
    );
    assert_eq!(
      route_html_from_page_path(
        Path::new("/project/src/pages/components/button.mdx"),
        pages_dir
      ),
      Some("/components/button.html".to_owned())
    );
    assert_eq!(
      route_html_from_page_path(Path::new("/project/src/components/Layout.tsx"), pages_dir),
      None
    );
    assert_eq!(
      route_html_from_page_path(Path::new("/project/src/pages/styles.css"), pages_dir),
      None
    );
  }

  #[test]
  fn test_detect_incremental_routes() {
    let routes_bundle = PathBuf::from("/dist/routes.js");
    let button_bundle = PathBuf::from("/dist/server/button.js");
    let alert_bundle = PathBuf::from("/dist/server/alert.js");
    let shared_bundle = PathBuf::from("/dist/server/shared.js");

    let mut previous = HashMap::new();
    previous.insert(routes_bundle.clone(), (100, 1));
    previous.insert(button_bundle.clone(), (200, 2));
    previous.insert(alert_bundle.clone(), (300, 3));
    previous.insert(shared_bundle.clone(), (400, 4));

    let mut bundle_route_map = HashMap::new();
    bundle_route_map.insert(routes_bundle.clone(), None);
    bundle_route_map.insert(button_bundle.clone(), Some("/components/button.html".to_owned()));
    bundle_route_map.insert(alert_bundle.clone(), Some("/components/alert.html".to_owned()));
    bundle_route_map.insert(shared_bundle.clone(), None);

    // Single page changed -> incremental 1-route prerender.
    let mut single_change = previous.clone();
    single_change.insert(button_bundle.clone(), (201, 22));
    assert_eq!(
      detect_incremental_routes(&previous, &single_change, &bundle_route_map),
      Some(vec!["/components/button.html".to_owned()])
    );

    // Two pages changed -> incremental 2-route prerender (sorted).
    let mut two_changes = single_change.clone();
    two_changes.insert(alert_bundle.clone(), (301, 33));
    assert_eq!(
      detect_incremental_routes(&previous, &two_changes, &bundle_route_map),
      Some(vec![
        "/components/alert.html".to_owned(),
        "/components/button.html".to_owned(),
      ])
    );

    // Shared non-page bundle changed -> fall back to full prerender.
    let mut shared_change = previous.clone();
    shared_change.insert(shared_bundle.clone(), (401, 44));
    assert_eq!(
      detect_incremental_routes(&previous, &shared_change, &bundle_route_map),
      None
    );

    // Bundle removed -> fall back to full prerender.
    let mut removed = previous.clone();
    removed.remove(&alert_bundle);
    assert_eq!(
      detect_incremental_routes(&previous, &removed, &bundle_route_map),
      None
    );
  }

  #[test]
  fn test_generate_routes_native_skips_content_edits_and_updates_on_page_changes() {
    use std::time::{SystemTime, UNIX_EPOCH};

    let unique = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap_or_default()
      .as_nanos();
    let dir = std::env::temp_dir().join(format!("parcel-rsc-router-cache-{unique}"));
    let pages_dir = dir.join("src/pages");
    let routes_out = dir.join("routes.ts");
    fs::create_dir_all(&pages_dir).unwrap();
    fs::write(pages_dir.join("index.tsx"), "export default () => null;\n").unwrap();

    let pages = ResolvedPagesGlob {
      pattern: "src/pages/**/*.{tsx,mdx}".to_owned(),
      pages_dir: pages_dir.clone(),
      sub_glob: "**/*.{tsx,mdx}".to_owned(),
    };
    let mut cache = RouteCache::default();

    let mut logs: Vec<String> = Vec::new();
    generate_routes_native(&pages, &routes_out, &mut cache, |m| logs.push(m.to_owned())).unwrap();
    assert_eq!(logs.len(), 1);
    assert!(routes_out.exists());

    // Editing page content without adding/removing files should not re-run generation or log.
    fs::write(
      pages_dir.join("index.tsx"),
      "export default () => <div>updated</div>;\n",
    )
    .unwrap();
    logs.clear();
    generate_routes_native(&pages, &routes_out, &mut cache, |m| logs.push(m.to_owned())).unwrap();
    assert!(logs.is_empty());

    // Adding a new page should regenerate routes.ts.
    fs::write(pages_dir.join("about.mdx"), "# About\n").unwrap();
    generate_routes_native(&pages, &routes_out, &mut cache, |m| logs.push(m.to_owned())).unwrap();
    assert_eq!(logs.len(), 1);
    let generated = fs::read_to_string(&routes_out).unwrap();
    assert!(generated.contains("\"/about\""));

    let _ = fs::remove_dir_all(&dir);
  }

  #[test]
  fn test_hash_bytes_differs_on_change() {
    assert_eq!(hash_bytes(b"bundle-v1"), hash_bytes(b"bundle-v1"));
    assert_ne!(hash_bytes(b"bundle-v1"), hash_bytes(b"bundle-v2"));
  }

  #[test]
  fn test_is_server_environment() {
    assert!(is_server_environment(Environment::Node));
    assert!(is_server_environment(Environment::Bun));
    assert!(is_server_environment(Environment::Deno));
    assert!(is_server_environment(Environment::Workerd));
    assert!(is_server_environment(Environment::ReactServer));
    assert!(!is_server_environment(Environment::Browser));
    assert!(!is_server_environment(Environment::WebWorker));
    assert!(!is_server_environment(Environment::ReactClient));
  }

  #[test]
  fn test_format_virtual_prerender_module() {
    let pages = vec![GeneratedRouteData {
      path: "/".to_owned(),
      slug: "index".to_owned(),
      rsc: "/index.rsc".to_owned(),
      html: "/index.html".to_owned(),
    }];
    let files = vec!["index.tsx".to_owned()];
    let out = format_virtual_prerender_module(
      &pages,
      &files,
      Path::new("/project/src/pages"),
      Path::new("/project/__parcel_rsc_prerender__.ts"),
    );
    assert!(out.contains("const flatRoutes = ["));
    assert!(out.contains("path: \"/\""));
    assert!(out.contains("import(\"./src/pages/index.js\")"));
    assert!(out.contains("__parcelRscPrerender"));
  }
}
