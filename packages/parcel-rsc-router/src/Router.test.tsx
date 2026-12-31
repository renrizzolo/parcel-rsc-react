import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RouterProvider,
  useCurrentRoute,
  useLocation,
  useRouter,
} from "./Router.js";
import { Link } from "./Link.js";
import {
  clearFetchCache,
  navigate as rscNavigate,
  prefetch as rscPrefetch,
} from "./rsc.js";
import { RouteData } from "./types.js";

// Mock rscNavigate and rscPrefetch
vi.mock("./rsc", () => ({
  cancelNavigation: vi.fn(),
  clearFetchCache: vi.fn(),
  navigate: vi.fn(),
  prefetch: vi.fn(),
}));

// Mock window.scrollTo
const originalScrollTo = window.scrollTo;

describe("Router", () => {
  const mockRoutes: RouteData[] = [
    { path: "/", rsc: "/index.rsc", html: "/index.html", slug: "index" },
    { path: "/about", rsc: "/about.rsc", html: "/about.html", slug: "about" },
    { path: "/blog", rsc: "/blog.rsc", html: "/blog.html", slug: "blog" },
  ];

  let mockElement: HTMLDivElement;

  beforeEach(() => {
    // Reset history state and location before each test
    window.history.replaceState(null, "", "http://localhost:3000/");

    window.scrollTo = vi.fn();
    // Mock scrollIntoView
    mockElement = document.createElement("div");
    mockElement.id = "section1";
    mockElement.setAttribute("data-testid", "section1");
    mockElement.scrollIntoView = vi.fn();
    document.body.appendChild(mockElement);

    vi.mocked(rscNavigate).mockImplementation(async (to, routes, onPush) => {
      // Simulate successful navigation
      onPush(to);
    });
  });

  afterEach(() => {
    window.scrollTo = originalScrollTo;
    document.body.removeChild(mockElement);
    vi.clearAllMocks();
  });

  const TestComponent = () => {
    const { navigate } = useRouter();
    const location = useLocation();
    const currentRoute = useCurrentRoute();

    return (
      <div>
        <span data-testid="pathname">{location.pathname}</span>
        <span data-testid="current-route-path">{currentRoute?.path}</span>
        <button onClick={() => navigate("/about")}>Go to About</button>
        <button onClick={() => navigate("/blog")}>Go to Blog</button>
        <button onClick={() => navigate("/blog#section1")}>
          Go to Blog with Hash
        </button>
        <button onClick={() => navigate("/blog#section2")}>
          Go to Section 2
        </button>
      </div>
    );
  };

  it("should provide navigate function via useRouter", async () => {
    render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    expect(screen.getByTestId("pathname").textContent).toBe("/");
    expect(screen.getByTestId("current-route-path").textContent).toBe("/");

    fireEvent.click(screen.getByText("Go to About"));

    await waitFor(() => {
      expect(rscNavigate).toHaveBeenCalledWith(
        "/about",
        mockRoutes,
        expect.any(Function)
      );
    });
  });

  it("should update location and current route on navigation", async () => {
    render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    fireEvent.click(screen.getByText("Go to About"));

    await waitFor(() => {
      expect(screen.getByTestId("pathname").textContent).toBe("/about");
      expect(screen.getByTestId("current-route-path").textContent).toBe(
        "/about"
      );
    });
  });

  it("should save scroll position on navigation and restore on popstate", async () => {
    // Set initial scroll position
    window.scrollY = 100;
    window.scrollX = 50;

    render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    // Navigate away
    fireEvent.click(screen.getByText("Go to About"));

    await waitFor(() => {
      expect(screen.getByTestId("pathname").textContent).toBe("/about");
    });

    // Expect scroll to top for new page
    await waitFor(() => {
      expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    });

    act(() => {
      window.history.back();
    });

    // Expect scroll to be restored
    await waitFor(() => {
      expect(window.scrollTo).toHaveBeenCalledWith(50, 100);
    });
  });

  it("should reset scroll to (0, 0) on consecutive route navigations and not use previous scroll position", async () => {
    window.scrollY = 250;
    window.scrollX = 0;

    render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    // Navigate to /about
    fireEvent.click(screen.getByText("Go to About"));

    await waitFor(() => {
      expect(screen.getByTestId("pathname").textContent).toBe("/about");
    });

    await waitFor(() => {
      expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    });

    // Simulate user scrolling on /about
    window.scrollY = 600;
    window.scrollX = 20;

    // Navigate to /blog
    vi.mocked(window.scrollTo).mockClear();
    fireEvent.click(screen.getByText("Go to Blog"));

    await waitFor(() => {
      expect(screen.getByTestId("pathname").textContent).toBe("/blog");
    });

    await waitFor(() => {
      expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    });

    // Go back to /about
    act(() => {
      window.history.back();
    });

    // Expect scroll to be restored for /about
    await waitFor(() => {
      expect(window.scrollTo).toHaveBeenCalledWith(20, 600);
    });
  });

  it("should scroll to hash if present", async () => {
    render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    fireEvent.click(screen.getByText("Go to Blog with Hash"));

    await waitFor(() => {
      // Expect scrollIntoView to be called on the hash element
      // oxlint-disable-next-line unbound-method
      expect(screen.getByTestId("section1").scrollIntoView).toHaveBeenCalled();
    });
  });

  it("should provide prefetch function via useRouter", async () => {
    const PrefetchComponent = () => {
      const { prefetch } = useRouter();
      return (
        <button onClick={() => void prefetch("/about")}>Prefetch About</button>
      );
    };

    render(
      <RouterProvider routes={mockRoutes}>
        <PrefetchComponent />
      </RouterProvider>
    );

    fireEvent.click(screen.getByText("Prefetch About"));

    await waitFor(() => {
      expect(rscPrefetch).toHaveBeenCalledWith("/about", mockRoutes);
    });
  });

  it("should prefetch on Link hover and focus after intent delay", async () => {
    render(
      <RouterProvider routes={mockRoutes}>
        <Link to="/about">About Link</Link>
      </RouterProvider>
    );

    const link = screen.getByText("About Link");

    fireEvent.mouseEnter(link);
    await waitFor(() => {
      expect(rscPrefetch).toHaveBeenCalledWith("/about", mockRoutes);
    });

    vi.mocked(rscPrefetch).mockClear();

    fireEvent.focus(link);
    await waitFor(() => {
      expect(rscPrefetch).toHaveBeenCalledWith("/about", mockRoutes);
    });
  });

  it("should cancel scheduled prefetch if mouse leaves before delay", () => {
    vi.useFakeTimers();
    try {
      render(
        <RouterProvider routes={mockRoutes}>
          <Link to="/about">About Link</Link>
        </RouterProvider>
      );

      const link = screen.getByText("About Link");

      fireEvent.mouseEnter(link);
      vi.advanceTimersByTime(20);
      fireEvent.mouseLeave(link);
      vi.advanceTimersByTime(100);

      expect(rscPrefetch).not.toHaveBeenCalled();

      // Pointer down triggers immediately without waiting for hover delay
      fireEvent.pointerDown(link);
      expect(rscPrefetch).toHaveBeenCalledWith("/about", mockRoutes);
    } finally {
      vi.useRealTimers();
    }
  });

  it("should handle in-page hash navigation without refetching RSC", async () => {
    const { unmount } = render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    // Initial navigation to /blog#section1
    fireEvent.click(screen.getByText("Go to Blog with Hash"));
    await waitFor(() => {
      expect(rscNavigate).toHaveBeenCalledTimes(1);
    });

    vi.mocked(rscNavigate).mockClear();

    // Now on /blog#section1, clicking a different hash on the same page
    fireEvent.click(screen.getByText("Go to Section 2"));

    await waitFor(() => {
      expect(window.location.hash).toBe("#section2");
    });

    // Should NOT call rscNavigate because it's on the same page, only hash changed
    expect(rscNavigate).not.toHaveBeenCalled();
    unmount();
  });

  it("should safely scroll to hash elements with numeric or special characters in ID", async () => {
    const numericElement = document.createElement("div");
    numericElement.id = "123-title";
    numericElement.setAttribute("data-testid", "numeric-section");
    numericElement.scrollIntoView = vi.fn();
    document.body.appendChild(numericElement);

    const NumericHashComponent = () => {
      const { navigate } = useRouter();
      return (
        <button onClick={() => navigate("/blog#123-title")}>
          Go to 123-title
        </button>
      );
    };

    render(
      <RouterProvider routes={mockRoutes}>
        <NumericHashComponent />
      </RouterProvider>
    );

    fireEvent.click(screen.getByText("Go to 123-title"));

    await waitFor(() => {
      // oxlint-disable-next-line unbound-method
      expect(numericElement.scrollIntoView).toHaveBeenCalled();
    });

    document.body.removeChild(numericElement);
  });

  it("should not scroll to top before forward navigation commits", async () => {
    window.scrollY = 400;
    window.scrollX = 10;

    let commitNavigation: (() => void) | null = null;
    vi.mocked(rscNavigate).mockImplementation(async (to, _routes, onCommit) => {
      commitNavigation = () => onCommit(to);
    });

    render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    vi.mocked(window.scrollTo).mockClear();
    fireEvent.click(screen.getByText("Go to About"));

    await waitFor(() => {
      expect(commitNavigation).not.toBeNull();
    });

    // Navigation is still in-flight: must not have scrolled yet
    await Promise.resolve();
    expect(window.scrollTo).not.toHaveBeenCalled();

    // Now simulate React committing the new RSC root
    act(() => {
      commitNavigation?.();
    });

    await waitFor(() => {
      expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    });
  });

  it("should not restore scroll before popstate navigation commits", async () => {
    window.scrollY = 300;
    window.scrollX = 15;

    render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    // Navigate to /about (uses default immediate mock)
    fireEvent.click(screen.getByText("Go to About"));
    await waitFor(() => {
      expect(screen.getByTestId("pathname").textContent).toBe("/about");
    });

    // Defer the popstate RSC navigation
    let commitBackNavigation: (() => void) | null = null;
    vi.mocked(rscNavigate).mockImplementation(async (to, _routes, onCommit) => {
      commitBackNavigation = () => onCommit(to);
    });

    vi.mocked(window.scrollTo).mockClear();

    act(() => {
      window.history.back();
    });

    await waitFor(() => {
      expect(commitBackNavigation).not.toBeNull();
    });

    // Popstate fired, but the previous page's RSC root has not committed yet
    await Promise.resolve();
    expect(window.scrollTo).not.toHaveBeenCalled();

    // Now commit the back navigation
    act(() => {
      commitBackNavigation?.();
    });

    await waitFor(() => {
      expect(window.scrollTo).toHaveBeenCalledWith(15, 300);
    });
  });

  it("should handle in-page hash popstate without refetching RSC", async () => {
    render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    // Navigate to /blog#section1
    fireEvent.click(screen.getByText("Go to Blog with Hash"));
    await waitFor(() => {
      expect(screen.getByTestId("pathname").textContent).toBe("/blog");
    });

    // Navigate to /blog#section2 (in-page hash change)
    fireEvent.click(screen.getByText("Go to Section 2"));
    await waitFor(() => {
      expect(window.location.hash).toBe("#section2");
    });

    vi.mocked(rscNavigate).mockClear();
    // oxlint-disable-next-line unbound-method
    vi.mocked(mockElement.scrollIntoView).mockClear();

    // Go back to /blog#section1
    act(() => {
      window.history.back();
    });

    await waitFor(() => {
      // oxlint-disable-next-line unbound-method
      expect(mockElement.scrollIntoView).toHaveBeenCalled();
    });

    expect(rscNavigate).not.toHaveBeenCalled();
  });

  it("should not jump scroll on initial mount when history state already stores a scroll position", () => {
    window.history.replaceState(
      { key: "stored", scrollX: 25, scrollY: 600 },
      "",
      "http://localhost:3000/about"
    );

    vi.mocked(window.scrollTo).mockClear();

    render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("should throw when useLocation is called outside RouterProvider", () => {
    const BadComponent = () => {
      useLocation();
      return null;
    };

    expect(() => render(<BadComponent />)).toThrow(
      "useLocation must be used within a RouterProvider"
    );
  });

  it("should prevent default, clear fetch cache, and refetch current route on parcelhmrreload", async () => {
    window.history.replaceState(
      null,
      "",
      "http://localhost:3000/about?tab=1#top"
    );

    render(
      <RouterProvider routes={mockRoutes}>
        <TestComponent />
      </RouterProvider>
    );

    const event = new Event("parcelhmrreload", { cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(clearFetchCache).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(rscNavigate).toHaveBeenCalledWith(
        "/about?tab=1#top",
        mockRoutes,
        expect.any(Function)
      );
    });
  });
});
