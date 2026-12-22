import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Непредвиденная ошибка интерфейса',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0F0F0E] text-[#ECEAE3] flex items-center justify-center px-6">
          <div className="max-w-lg w-full border-t border-b border-[#2A2A27] py-8 space-y-4">
            <p className="font-mono text-xs text-[#D89B3C]">Сбой загрузки</p>
            <h1 className="text-xl font-medium">Не удалось отобразить страницу</h1>
            <p className="text-sm text-[#8F8D85] leading-relaxed">
              Попробуйте обновить вкладку. Если ошибка повторяется, проверьте настройки доступа к базе данных.
            </p>
            <p className="font-mono text-xs text-[#5F5D57] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-2 border border-[#3A3A35] px-4 py-2 font-mono text-xs text-[#ECEAE3] hover:bg-[#191917] transition-colors cursor-pointer"
            >
              Перезагрузить
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
