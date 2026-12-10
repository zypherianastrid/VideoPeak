import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "./Button";
import { Icon } from "./Icon";
import styles from "./ErrorBoundary.module.css";

export interface ErrorBoundaryProps {
  section: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[Vistra ErrorBoundary:${this.props.section}]`, error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div
        className={styles.wrap}
        role="alert"
        data-testid="app-error-boundary"
        data-error-section={this.props.section}
      >
        <div className={styles.card}>
          <div className={styles.iconBox}>
            <Icon name="alert-circle" size={18} />
          </div>
          <div className={styles.copy}>
            <div className={styles.title}>Terjadi kendala pada {this.props.section}</div>
            <div className={styles.message}>{this.state.error.message || "Kesalahan tak terduga"}</div>
          </div>
          <div className={styles.actions}>
            <Button variant="primary" icon="rotate-ccw" onClick={this.handleReset}>
              Muat ulang tampilan
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
