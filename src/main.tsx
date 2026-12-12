import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

// 防白屏：任何渲染錯誤都顯示可操作的提示，不要整頁空白。
// （2026-12-12 線上白屏是 hooks 順序改變，修復在 App.tsx；這裡是最後防線。）
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error('[三國戰棋] 渲染錯誤', error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, fontFamily: 'sans-serif' }}>
        <div style={{ maxWidth: 520, textAlign: 'center', lineHeight: 1.7 }}>
          <h1>遊戲載入出問題了</h1>
          <p>先重新整理一次；如果還是一樣，可能是舊存檔資料不相容，可以清掉本機存檔再開。</p>
          <p style={{ color: '#888', fontSize: 13, wordBreak: 'break-all' }}>{this.state.error.message}</p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button onClick={() => window.location.reload()}>重新整理</button>
            <button
              onClick={() => {
                try {
                  Object.keys(localStorage)
                    .filter((k) => k.startsWith('sanguo_'))
                    .forEach((k) => localStorage.removeItem(k));
                } catch {
                  // 清不掉就只重新整理
                }
                window.location.reload();
              }}
            >
              清掉本機存檔並重新整理
            </button>
          </div>
        </div>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
