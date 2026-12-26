## Component boundaries and tests

- Extract a distinct UI element into a named component when it owns its
  own rendering rules, states, or interactions. Keep simple markup inline.
- When extracting a component, move tests for its own behavior into a
  colocated `<Component>.test.tsx` file. Test the component directly.
- Keep tests in the parent when they verify how multiple components work
  together, such as shared alignment or ordering.

## Styling

- Keep theme tokens, base styles, and shared layout and control styles in `src/style.css`.
- Colocate component and page styles in `*.module.css`. Share a module when multiple components depend on the same layout, such as transcript activity rows.
- Keep responsive rules with the styles they modify. Use refs, semantic attributes, or data attributes for behavior rather than CSS classes.
