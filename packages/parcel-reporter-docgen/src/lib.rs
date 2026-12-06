use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::time::SystemTime;

use parcel_plugin::{
  CodeFrame, CodeHighlight, Config, Diagnostic, LogLevel, Options, Plugin, register_plugin,
};
use serde::Deserialize;
use wax::Glob;

const PACKAGE_NAME: &str = "@renr/parcel-reporter-docgen";

#[derive(Debug, Default, Clone, Deserialize, PartialEq, Eq)]
struct DocgenConfig {
  source: Option<String>,
  output: Option<String>,
  tsconfig: Option<String>,
}

#[derive(Debug, Default, Clone, Deserialize, PartialEq, Eq)]
struct PackageJson {
  #[serde(rename = "@renr/parcel-reporter-docgen")]
  plugin_config: Option<DocgenConfig>,
}

#[derive(Debug, Clone)]
struct ResolvedDocgenConfig {
  root_dir: PathBuf,
  pkg_path: PathBuf,
  source: Option<String>,
  output: Option<String>,
  tsconfig: Option<String>,
}

pub struct DocgenReporter {
  config: ResolvedDocgenConfig,
}

impl DocgenReporter {
  fn resolve_config(config: &Config, options: &Options) -> Result<ResolvedDocgenConfig, Diagnostic> {
    let inline = if config.bytes().is_empty() {
      DocgenConfig::default()
    } else {
      serde_json::from_slice::<DocgenConfig>(config.bytes())
        .map_err(|err| Diagnostic::new(format!("Invalid {PACKAGE_NAME} configuration: {err}")))?
    };

    let rc_dir = config
      .path()
      .parent()
      .filter(|p| !p.as_os_str().is_empty())
      .map(Path::to_path_buf);
    let project_root = options.project_root();
    let cwd_opt = std::env::current_dir().ok();

    let (root_dir, pkg_path, pkg_docgen) = if inline.source.is_some() {
      let root_dir = rc_dir.clone().unwrap_or_else(|| project_root.clone());
      let pkg_path = root_dir.join("package.json");
      let pkg = load_package_json(&pkg_path, options)
        .unwrap_or_default()
        .plugin_config
        .unwrap_or_default();
      (root_dir, pkg_path, pkg)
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

      let chosen = loaded
        .iter()
        .find(|(_, _, pkg)| {
          pkg
            .as_ref()
            .and_then(|p| p.plugin_config.as_ref())
            .and_then(|c| c.source.as_ref())
            .is_some()
        })
        .or_else(|| loaded.iter().find(|(_, _, pkg)| pkg.is_some()))
        .cloned();

      match chosen {
        Some((dir, pkg_path, pkg)) => (
          dir,
          pkg_path,
          pkg
            .unwrap_or_default()
            .plugin_config
            .unwrap_or_default(),
        ),
        None => {
          let dir = rc_dir.clone().unwrap_or(project_root);
          let pkg_path = dir.join("package.json");
          (dir, pkg_path, DocgenConfig::default())
        }
      }
    };

    let source = inline.source.or(pkg_docgen.source);
    let output = inline
      .output
      .map(|path| resolve_inline_path(config, rc_dir.is_some(), &path))
      .or(pkg_docgen.output);
    let tsconfig = inline
      .tsconfig
      .map(|path| resolve_inline_path(config, rc_dir.is_some(), &path))
      .or(pkg_docgen.tsconfig);

    Ok(ResolvedDocgenConfig {
      root_dir,
      pkg_path,
      source,
      output,
      tsconfig,
    })
  }
}

impl Plugin for DocgenReporter {
  fn new(config: &Config, options: &Options) -> Result<Self, Diagnostic> {
    let resolved = Self::resolve_config(config, options)?;
    Ok(Self { config: resolved })
  }

  fn build_start(&self, options: &Options) -> Result<(), Diagnostic> {
    let Some(ref source) = self.config.source else {
      return Err(missing_source_diagnostic(&self.config.pkg_path));
    };

    let project_root = options.project_root();
    let Some(cli_path) = find_docgen_cli(&self.config.root_dir, &project_root) else {
      return Err(Diagnostic::new(format!(
        "Could not locate {PACKAGE_NAME} CLI (dist/esm/cli.mjs) from \"{}\" or \"{}\".",
        self.config.root_dir.display(),
        project_root.display()
      )));
    };

    if are_docgen_outputs_up_to_date(
      source,
      &self.config.root_dir,
      self.config.output.as_deref().unwrap_or("docgen"),
      self.config.tsconfig.as_deref(),
      &cli_path,
    ) {
      return Ok(());
    }

    let mut cmd = Command::new("node");
    cmd
      .arg(&cli_path)
      .arg("--root")
      .arg(&self.config.root_dir)
      .arg("--source")
      .arg(source);

    if let Some(ref output) = self.config.output {
      cmd.arg("--output").arg(output);
    }
    if let Some(ref tsconfig) = self.config.tsconfig {
      cmd.arg("--tsconfig").arg(tsconfig);
    }

    let output = cmd
      .current_dir(&self.config.root_dir)
      .output()
      .map_err(|err| Diagnostic::new(format!("Failed to run parcel-docgen: {err}")))?;

    if !output.status.success() {
      let stderr = String::from_utf8_lossy(&output.stderr);
      let stdout = String::from_utf8_lossy(&output.stdout);
      return Err(Diagnostic::new(format!(
        "parcel-docgen failed:\n{}{}",
        stdout, stderr
      )));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines().filter(|l| !l.trim().is_empty()) {
      options.log(LogLevel::Info, line);
    }

    Ok(())
  }
}

register_plugin!(DocgenReporter);

fn missing_source_diagnostic(pkg_path: &Path) -> Diagnostic {
  let mut frame = CodeFrame::file(pkg_path)
    .with_code(
      "{\n  \"@renr/parcel-reporter-docgen\": {\n    \"source\": \"../packages/ui/src/**/*.{ts,tsx}\",\n    \"output\": \"docs/components\"\n  }\n}",
    )
    .with_highlight(
      CodeHighlight::at(2, 3)
        .to(5, 4)
        .with_message(
          "Add a \"@renr/parcel-reporter-docgen\" source to generate docs for your UI components.",
        ),
    );
  frame.language = Some("json".to_owned());

  Diagnostic::new(format!(
    "No \"{PACKAGE_NAME}\" source found in .parcelrc or package.json.\nNOTE: Configure \"source\" in .parcelrc or in package.json under \"{PACKAGE_NAME}\"."
  ))
  .with_code_frame(frame)
  .with_hint(format!(
    "Add a \"{PACKAGE_NAME}\" config with a source glob (e.g. \"../packages/ui/src/**/*.{{ts,tsx}}\") in .parcelrc or package.json."
  ))
}

fn resolve_inline_path(config: &Config, has_rc_dir: bool, value: &str) -> String {
  if has_rc_dir {
    config.resolve_path(value).to_string_lossy().into_owned()
  } else {
    value.to_owned()
  }
}

fn load_package_json(path: &Path, options: &Options) -> Option<PackageJson> {
  let content = options.read_to_string(path).ok()?;
  serde_json::from_str(&content).ok()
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

fn find_docgen_cli(root_dir: &Path, project_root: &Path) -> Option<PathBuf> {
  let rel_cli = Path::new("node_modules/@renr/parcel-reporter-docgen/dist/esm/cli.mjs");

  for ancestor in root_dir.ancestors() {
    let candidate = ancestor.join(rel_cli);
    if candidate.is_file() {
      return Some(candidate);
    }
  }

  for ancestor in project_root.ancestors() {
    let candidate = ancestor.join(rel_cli);
    if candidate.is_file() {
      return Some(candidate);
    }
  }

  let workspace_candidate = project_root.join("packages/parcel-reporter-docgen/dist/esm/cli.mjs");
  if workspace_candidate.is_file() {
    return Some(workspace_candidate);
  }

  None
}

fn file_mtime(path: &Path) -> Option<SystemTime> {
  fs::metadata(path).ok()?.modified().ok()
}

fn max_existing_mtime(paths: &[PathBuf]) -> Option<SystemTime> {
  paths.iter().filter_map(|p| file_mtime(p)).max()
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

fn normalize_ext_glob(pattern: &str) -> String {
  if let Some(start) = pattern.find(".(")
    && let Some(end_offset) = pattern[start + 2..].find(')')
  {
    let end = start + 2 + end_offset;
    let inner = pattern[start + 2..end].replace('|', ",");
    return format!("{}.{{{}}}{}", &pattern[..start], inner, &pattern[end + 1..]);
  }
  pattern.to_owned()
}

fn split_glob_dir_and_pattern(pattern: &str) -> (String, String) {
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
    let sub = normalize_ext_glob(&pattern[sep_idx + 1..].replace('\\', "/"));
    (dir, sub)
  } else {
    (String::new(), normalize_ext_glob(&pattern.replace('\\', "/")))
  }
}

/// Fast-path freshness check matching `generateProps()` mtime logic natively in Rust so
/// `build_start` avoids spawning Node and loading TypeScript when all outputs are current.
fn are_docgen_outputs_up_to_date(
  source_pattern: &str,
  root_dir: &Path,
  output: &str,
  tsconfig: Option<&str>,
  cli_path: &Path,
) -> bool {
  let (dir_prefix, sub_glob) = split_glob_dir_and_pattern(source_pattern);
  let search_dir = normalize_lexical_path(root_dir, &dir_prefix);
  if !search_dir.is_dir() {
    return false;
  }

  let Ok(glob) = Glob::new(&sub_glob) else {
    return false;
  };

  let output_dir = normalize_lexical_path(root_dir, output);
  if !output_dir.is_dir() {
    return false;
  }

  let tsconfig_path = tsconfig
    .map(|p| normalize_lexical_path(root_dir, p))
    .unwrap_or_else(|| normalize_lexical_path(root_dir, "./tsconfig.json"));

  let mut dep_paths = vec![tsconfig_path];
  if let Some(cli_dir) = cli_path.parent() {
    dep_paths.push(cli_dir.join("generate-props.mjs"));
    dep_paths.push(cli_dir.join("type-expander.mjs"));
  }
  let dep_mtime = max_existing_mtime(&dep_paths);

  let mut matched_any = false;
  for entry in glob.walk(&search_dir) {
    let Ok(entry) = entry else {
      return false;
    };
    let path = entry.path();
    if !path.is_file() {
      continue;
    }
    matched_any = true;

    let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
      return false;
    };
    let output_file = output_dir.join(format!("{stem}.json"));
    let dts_file = output_dir.join(format!("{stem}.d.json.ts"));
    let (Some(out_mtime), Some(dts_mtime)) = (file_mtime(&output_file), file_mtime(&dts_file))
    else {
      return false;
    };
    let Some(src_mtime) = file_mtime(path) else {
      return false;
    };

    let required_mtime = match dep_mtime {
      Some(dep) if dep > src_mtime => dep,
      _ => src_mtime,
    };

    if out_mtime < required_mtime || dts_mtime < required_mtime {
      return false;
    }
  }

  matched_any
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::time::{SystemTime, UNIX_EPOCH};

  #[test]
  fn test_deserialize_docgen_config_and_package_json() {
    let inline: DocgenConfig = serde_json::from_str(
      r#"{"source":"src/components/**/*.tsx","output":"docs/components","tsconfig":"./tsconfig.json"}"#,
    )
    .expect("inline docgen config");
    assert_eq!(inline.source.as_deref(), Some("src/components/**/*.tsx"));
    assert_eq!(inline.output.as_deref(), Some("docs/components"));
    assert_eq!(inline.tsconfig.as_deref(), Some("./tsconfig.json"));

    let pkg: PackageJson = serde_json::from_str(
      r#"{"name":"app","@renr/parcel-reporter-docgen":{"source":"./src/*.tsx"}}"#,
    )
    .expect("package json");
    assert_eq!(
      pkg.plugin_config.and_then(|c| c.source).as_deref(),
      Some("./src/*.tsx")
    );
  }

  #[test]
  fn test_find_docgen_cli_walks_ancestors() {
    let unique = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap_or_default()
      .as_nanos();
    let base = std::env::temp_dir().join(format!("parcel-docgen-cli-test-{unique}"));
    let nested = base.join("apps/docs");
    let cli_file = base.join("node_modules/@renr/parcel-reporter-docgen/dist/esm/cli.mjs");

    fs::create_dir_all(&nested).unwrap();
    fs::create_dir_all(cli_file.parent().unwrap()).unwrap();
    fs::write(&cli_file, "export {};\n").unwrap();

    let found = find_docgen_cli(&nested, &base);
    assert_eq!(found.as_deref(), Some(cli_file.as_path()));

    let _ = fs::remove_dir_all(&base);
  }

  #[test]
  fn test_are_docgen_outputs_up_to_date_detects_missing_and_stale() {
    let unique = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap_or_default()
      .as_nanos();
    let base = std::env::temp_dir().join(format!("parcel-docgen-fresh-test-{unique}"));
    let src_dir = base.join("packages/ui/src");
    let app_dir = base.join("apps/docs");
    let out_dir = app_dir.join("docgen/components");
    let cli_file = base.join("cli.mjs");

    fs::create_dir_all(&src_dir).unwrap();
    fs::create_dir_all(&out_dir).unwrap();
    fs::write(app_dir.join("tsconfig.json"), "{}\n").unwrap();
    fs::write(&cli_file, "export {};\n").unwrap();
    fs::write(src_dir.join("Button.tsx"), "export function Button() {}\n").unwrap();

    // Missing output JSON -> stale
    assert!(!are_docgen_outputs_up_to_date(
      "../../packages/ui/src/*.{ts,tsx}",
      &app_dir,
      "docgen/components",
      None,
      &cli_file
    ));

    // Write output JSON only (missing .d.json.ts) -> still stale
    std::thread::sleep(std::time::Duration::from_millis(20));
    fs::write(out_dir.join("Button.json"), "{}\n").unwrap();
    assert!(!are_docgen_outputs_up_to_date(
      "../../packages/ui/src/*.{ts,tsx}",
      &app_dir,
      "docgen/components",
      None,
      &cli_file
    ));

    // Write sibling .d.json.ts after source -> up to date
    fs::write(out_dir.join("Button.d.json.ts"), "export default {};\n").unwrap();
    assert!(are_docgen_outputs_up_to_date(
      "../../packages/ui/src/*.{ts,tsx}",
      &app_dir,
      "docgen/components",
      None,
      &cli_file
    ));

    // Touch source after output -> stale
    std::thread::sleep(std::time::Duration::from_millis(20));
    fs::write(src_dir.join("Button.tsx"), "export function Button() { return null; }\n").unwrap();
    assert!(!are_docgen_outputs_up_to_date(
      "../../packages/ui/src/*.{ts,tsx}",
      &app_dir,
      "docgen/components",
      None,
      &cli_file
    ));

    let _ = fs::remove_dir_all(&base);
  }

  #[test]
  fn test_split_glob_and_normalize_paths_with_parent_and_braces() {
    assert_eq!(
      split_glob_dir_and_pattern("../../packages/core/src/components/*.{ts,tsx}"),
      (
        "../../packages/core/src/components".to_owned(),
        "*.{ts,tsx}".to_owned()
      )
    );
    assert_eq!(
      split_glob_dir_and_pattern("src/components/**/*.?(ts|tsx)"),
      ("src/components".to_owned(), "**/*.?(ts|tsx)".to_owned())
    );
    assert_eq!(
      split_glob_dir_and_pattern("src/components/**/*.(ts|tsx)"),
      ("src/components".to_owned(), "**/*.{ts,tsx}".to_owned())
    );

    let root = Path::new("/repo/apps/docs");
    assert_eq!(
      normalize_lexical_path(root, "../../packages/core/src/components"),
      PathBuf::from("/repo/packages/core/src/components")
    );
  }
}
