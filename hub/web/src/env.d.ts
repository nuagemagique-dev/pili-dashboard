interface ImportMeta {
  /** Read by the helpers shared with the dashboard at the root; false here. */
  readonly dev: boolean
}

// For the linter, which does not read .vue files; vue-tsc uses their real types.
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent
  export default component
}
