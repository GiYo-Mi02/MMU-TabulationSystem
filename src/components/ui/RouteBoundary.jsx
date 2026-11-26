import { Component } from "react";
import { Button } from "./Button";

export default class RouteBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="data-state" role="alert">
        <h1>This view could not open</h1>
        <p>Reload to try again. Unsaved input may be lost.</p>
        <Button onClick={() => window.location.reload()}>Reload page</Button>
      </div>
    );
  }
}
