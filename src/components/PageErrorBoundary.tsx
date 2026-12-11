import { Component, type ReactNode } from 'react';

/**
 * Catches a page whose code could not be loaded (offline, or the files were replaced by a newer release and one reload did not help)
 * so the visitor sees a way forward, not a blank screen. The header and footer around it stay.
 */
export default class PageErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page-fallback page-load-error" role="alert">
        <p>تعذّر تحميل هذه الصفحة. تأكد من الاتصال بالإنترنت ثم حاول مرة أخرى.</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>إعادة المحاولة</button>
      </div>
    );
  }
}
