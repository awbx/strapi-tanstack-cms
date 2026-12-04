// jsdom lacks what some Radix primitives measure with.
if (typeof window !== 'undefined' && !('ResizeObserver' in window)) {
  class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { ResizeObserver })
}

// The router restores scroll on navigation; jsdom has no layout to scroll.
if (typeof window !== 'undefined') window.scrollTo = () => undefined
