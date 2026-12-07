import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { useVirtualizer, useWindowVirtualizer } from "@tanstack/react-virtual";

export function useDashboardVirtualizer({
  count,
  estimateSize,
  overscan = 6,
  getItemKey,
}: {
  count: number;
  estimateSize: (index: number) => number;
  overscan?: number;
  getItemKey?: (index: number) => string | number;
}) {
  const [listElement, setListElement] = useState<HTMLElement | null>(null);
  const [scrollContext, setScrollContext] = useState<{
    scrollElement: HTMLElement | null;
    scrollMargin: number;
  }>({
    scrollElement: null,
    scrollMargin: 0,
  });

  const listRef = useCallback((node: HTMLElement | null) => {
    setListElement(node);
  }, []);

  useLayoutEffect(() => {
    if (!listElement) return;

    const update = () => {
      const dashboardEl =
        listElement.closest<HTMLElement>("[data-dashboard-scroll]") ?? null;
      const computed = dashboardEl ? getComputedStyle(dashboardEl) : null;
      const isBoundedScroller = Boolean(
        dashboardEl &&
          computed &&
          (computed.overflowY === "auto" || computed.overflowY === "scroll") &&
          dashboardEl.clientHeight > 0 &&
          dashboardEl.getBoundingClientRect().height <= window.innerHeight + 2 &&
          (dashboardEl.scrollHeight > dashboardEl.clientHeight + 1 ||
            dashboardEl.className.includes("h-svh")),
      );

      const listRect = listElement.getBoundingClientRect();
      if (isBoundedScroller && dashboardEl) {
        const scrollMargin =
          listRect.top -
          dashboardEl.getBoundingClientRect().top +
          dashboardEl.scrollTop;
        setScrollContext((prev) =>
          prev.scrollElement === dashboardEl &&
          Math.abs(prev.scrollMargin - scrollMargin) < 1
            ? prev
            : { scrollElement: dashboardEl, scrollMargin },
        );
      } else {
        const scrollMargin = listRect.top + window.scrollY;
        setScrollContext((prev) =>
          prev.scrollElement === null &&
          Math.abs(prev.scrollMargin - scrollMargin) < 1
            ? prev
            : { scrollElement: null, scrollMargin },
        );
      }
    };

    update();
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(listElement);
    if (listElement.parentElement) {
      resizeObserver.observe(listElement.parentElement);
    }
    window.addEventListener("resize", update);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [count, listElement]);

  const useElementScroller = Boolean(scrollContext.scrollElement);

  const elementVirtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollContext.scrollElement,
    estimateSize,
    overscan,
    scrollMargin: scrollContext.scrollMargin,
    initialRect: { width: 1200, height: 900 },
    getItemKey,
    enabled: useElementScroller,
  });

  const windowVirtualizer = useWindowVirtualizer({
    count,
    estimateSize,
    overscan,
    scrollMargin: scrollContext.scrollMargin,
    initialRect: { width: 1200, height: 900 },
    getItemKey,
    enabled: !useElementScroller,
  });

  const activeVirtualizer = useElementScroller
    ? elementVirtualizer
    : windowVirtualizer;
  const virtualItems = activeVirtualizer.getVirtualItems();

  const useFallbackSlice = virtualItems.length === 0 && count > 0;
  const renderedIndexes = useMemo(
    () =>
      useFallbackSlice
        ? Array.from({ length: Math.min(count, 15) }, (_, index) => index)
        : virtualItems.map((item) => item.index),
    [count, useFallbackSlice, virtualItems],
  );

  const paddingTop =
    !useFallbackSlice && virtualItems.length > 0
      ? Math.max(0, virtualItems[0].start - scrollContext.scrollMargin)
      : 0;
  const paddingBottom =
    !useFallbackSlice && virtualItems.length > 0
      ? Math.max(
          0,
          activeVirtualizer.getTotalSize() -
            (virtualItems[virtualItems.length - 1].end -
              scrollContext.scrollMargin),
        )
      : 0;

  return {
    listRef,
    virtualizer: activeVirtualizer,
    measureElement: activeVirtualizer.measureElement,
    renderedIndexes,
    paddingTop,
    paddingBottom,
  };
}
