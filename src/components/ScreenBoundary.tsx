import { RefreshCw } from 'lucide-react';
import { Component, type ReactNode } from 'react';

interface Props {
  /** The screen being shown; a different one starts afresh. */
  resetKey: string;
  title: string;
  message: string;
  reload: string;
  children: ReactNode;
}

interface State {
  failed: boolean;
  key: string;
}

/**
 * Catches a screen that fails to load or to draw, so one bad screen leaves the rest of the app (the tab bar, the other screens) alone
 * and says what to do, instead of the whole app going blank.
 */
export class ScreenBoundary extends Component<Props, State> {
  state: State = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }

  componentDidCatch(error: unknown) {
    console.error('A screen failed', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex min-h-[50dvh] flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-headline text-slate-900 dark:text-white">{this.props.title}</p>
        <p className="max-w-sm text-footnote text-slate-600 dark:text-slate-400">{this.props.message}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-fill px-5 text-footnote font-semibold text-on-fill active:scale-95"
        >
          <RefreshCw size={16} aria-hidden="true" />
          {this.props.reload}
        </button>
      </div>
    );
  }
}
