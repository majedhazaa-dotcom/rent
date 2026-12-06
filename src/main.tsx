import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'حدث خطأ غير متوقع في عرض الصفحة' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#142840] p-6 text-right" dir="rtl">
          <div className="bg-white rounded-2xl border-2 border-[#D4AD58] p-6 max-w-md w-full space-y-4">
            <h1 className="text-lg font-black text-[#142840]">حدث خطأ مؤقت في الواجهة</h1>
            <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 p-3 rounded-xl">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="w-full py-2.5 rounded-xl bg-[#142840] text-[#F3D78D] text-xs font-black cursor-pointer"
            >
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
