// Last-resort safety net (bug-fix note, see interactivityEditor.ts's
// buildHtml()): the panel must NEVER render blank with no visible
// explanation, even for failures this fix didn't anticipate. Wraps <App/> in
// main.tsx. React error boundaries catch errors thrown during rendering,
// lifecycle methods, and (since React 16) passive-effect callbacks
// (useEffect bodies) anywhere in the tree below them - which would have
// caught the original cross-origin `new Worker(...)` SecurityError too,
// since it threw synchronously inside GraphView's mount effect. They do NOT
// catch errors in the boundary's own render, in event handlers, or in
// truly-async callbacks (a rejected Promise's .catch, a setTimeout) - see
// main.tsx's top-level try/catch for the outermost belt-and-suspenders layer
// that covers bootstrap failures from before React even starts.

import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    // eslint-disable-next-line no-console
    console.error("glTF Interactivity Graph: unhandled error", error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div style={{ padding: 16 }}>
          <div className="gi-banner gi-banner-error">
            glTF Interactivity Graph hit an unexpected error and stopped: {this.state.error.message}
            <br />
            Check the webview developer tools console (Help &gt; Toggle Developer Tools, or the "Developer: Open
            Webview Developer Tools" command) for details.
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
