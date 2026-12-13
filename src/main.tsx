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

// 離線快取：有網路先開一次，之後沒網路重新整理也能進遊戲（單人模式）。
// scope 用相對路徑，GitHub Pages 子路徑 /sanguo-tactics/ 也正確。
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .then((reg) => reg.update())
      .catch(() => {
        // 註冊失敗不擋遊戲，線上照常玩，只是沒有離線快取
      });
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
