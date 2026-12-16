export interface StatusLayoutProps {
  title: string;
  description: string;
  status: 404 | 500;
  onHome?: () => void;
  onRetry?: () => void;
}
