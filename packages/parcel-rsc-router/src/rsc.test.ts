import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchRSC } from "@parcel/rsc/client";
import { updateRoot } from "./client-entry.js";
import { cancelNavigation, fetchCache, navigate } from "./rsc.js";
import type { RouteData } from "./types.js";

vi.mock("@parcel/rsc/client", () => ({
  fetchRSC: vi.fn(),
}));

vi.mock("./client-entry.js", () => ({
  updateRoot: vi.fn(),
}));

describe("rsc navigate", () => {
  const routes: RouteData[] = [
    { path: "/", rsc: "/index.rsc", html: "/index.html", slug: "index" },
    { path: "/about", rsc: "/about.rsc", html: "/about.html", slug: "about" },
    { path: "/blog", rsc: "/blog.rsc", html: "/blog.html", slug: "blog" },
    { path: "/404", rsc: "/404.rsc", html: "/404.html", slug: "404" },
  ];

  beforeEach(() => {
    fetchCache.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    fetchCache.clear();
  });

  it("invokes onCommit only after updateRoot commits the new root", async () => {
    const mockRoot = { type: "about-page" };
    vi.mocked(fetchRSC).mockResolvedValue(mockRoot);

    let commitCallback: (() => void) | undefined;
    vi.mocked(updateRoot).mockImplementation((_value, cb) => {
      commitCallback = cb;
    });

    const onCommit = vi.fn();
    await navigate("/about", routes, onCommit);

    expect(updateRoot).toHaveBeenCalledWith(mockRoot, expect.any(Function));
    // Must NOT have called onCommit before updateRoot's commit callback runs
    expect(onCommit).not.toHaveBeenCalled();

    commitCallback?.();
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("/about");
  });

  it("ignores stale navigations when a newer navigation supersedes them", async () => {
    let resolveSlow!: (value: unknown) => void;
    let resolveFast!: (value: unknown) => void;

    vi.mocked(fetchRSC)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSlow = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFast = resolve;
          })
      );

    vi.mocked(updateRoot).mockImplementation((_value, cb) => {
      cb?.();
    });

    const onSlowCommit = vi.fn();
    const onFastCommit = vi.fn();

    const slowPromise = navigate("/about", routes, onSlowCommit);
    const fastPromise = navigate("/blog", routes, onFastCommit);

    resolveFast({ type: "blog-page" });
    await fastPromise;

    expect(onFastCommit).toHaveBeenCalledWith("/blog");

    resolveSlow({ type: "about-page" });
    await slowPromise;

    expect(onSlowCommit).not.toHaveBeenCalled();
    expect(updateRoot).toHaveBeenCalledTimes(1);
  });

  it("does not commit an in-flight navigation after cancelNavigation", async () => {
    let resolveFetch!: (value: unknown) => void;
    vi.mocked(fetchRSC).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );

    const onCommit = vi.fn();
    const navPromise = navigate("/about", routes, onCommit);

    cancelNavigation();
    resolveFetch({ type: "about-page" });
    await navPromise;

    expect(updateRoot).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("preserves original pathname in onCommit when falling back to /404", async () => {
    const mock404Root = { type: "404-page" };
    vi.mocked(fetchRSC).mockResolvedValue(mock404Root);

    let commitCallback: (() => void) | undefined;
    vi.mocked(updateRoot).mockImplementation((_value, cb) => {
      commitCallback = cb;
    });

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onCommit = vi.fn();

    await navigate("/missing-page", routes, onCommit);

    // Wait for the recursive /404 navigation microtask to reach updateRoot
    await vi.waitFor(() => {
      expect(updateRoot).toHaveBeenCalledWith(
        mock404Root,
        expect.any(Function)
      );
    });

    expect(onCommit).not.toHaveBeenCalled();
    commitCallback?.();
    expect(onCommit).toHaveBeenCalledWith("/missing-page");

    warnSpy.mockRestore();
  });
});
