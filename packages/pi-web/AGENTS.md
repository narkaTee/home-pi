## Component boundaries and tests

- Extract a distinct UI element into a named component when it owns its
  own rendering rules, states, or interactions. Keep simple markup inline.
- When extracting a component, move tests for its own behavior into a
  colocated `<Component>.test.tsx` file. Test the component directly.
- Keep tests in the parent when they verify how multiple components work
  together, such as shared alignment or ordering.
