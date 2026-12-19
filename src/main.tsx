import { StrictMode, Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/tokens.css'
import './styles/soft-minimal.css'
import App from './App.tsx'

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

class GlobalErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('SAATHI Uncaught Application Error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#F4F1DE',
          color: '#222925',
          padding: '20px',
          fontFamily: 'Inter, system-ui, sans-serif',
          textAlign: 'center'
        }}>
          <div style={{
            maxWidth: '480px',
            width: '100%',
            background: '#FFFFFF',
            border: '1px solid rgba(255, 111, 89, 0.45)',
            borderRadius: '14px',
            padding: '24px',
            boxShadow: '0 8px 24px rgba(34, 41, 37, 0.08)'
          }}>
            <div style={{
              width: 40,
              height: 40,
              margin: '0 auto 12px',
              borderRadius: '10px',
              background: '#FFF0ED',
              color: '#B53523',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: '0.9rem'
            }}>181</div>
            <h1 style={{ fontSize: '1.15rem', fontWeight: 700, margin: '0 0 8px 0', color: '#222925' }}>
              SAATHI 181 Recovery
            </h1>
            <p style={{ fontSize: '0.84rem', color: '#5C6560', margin: '0 0 16px 0', lineHeight: 1.5 }}>
              The interface encountered an unexpected error. If you need immediate help, dial 112 directly from your phone.
            </p>

            {this.state.error && (
              <div style={{
                background: '#FCFBF7',
                border: '1px solid rgba(34, 41, 37, 0.1)',
                borderRadius: '8px',
                padding: '10px',
                fontSize: '0.74rem',
                color: '#B53523',
                fontFamily: 'monospace',
                textAlign: 'left',
                overflowX: 'auto',
                marginBottom: '16px',
                maxHeight: '100px'
              }}>
                {this.state.error.message || String(this.state.error)}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                onClick={() => window.location.reload()}
                style={{
                  background: '#588157',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '10px 16px',
                  fontWeight: 600,
                  fontSize: '0.86rem',
                  cursor: 'pointer'
                }}
              >
                Reload SAATHI
              </button>

              <a
                href="tel:112"
                style={{
                  background: '#FF6F59',
                  color: '#FFFFFF',
                  textDecoration: 'none',
                  borderRadius: '8px',
                  padding: '10px 16px',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  display: 'block'
                }}
              >
                Immediate Emergency: Call 112
              </a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GlobalErrorBoundary>
      <App />
    </GlobalErrorBoundary>
  </StrictMode>,
)
