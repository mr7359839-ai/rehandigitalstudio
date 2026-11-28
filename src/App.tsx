import React from 'react';
import { AuthProvider } from './lib/auth.tsx';
import { ConsentProvider } from './lib/consent.tsx';
import { RouterProvider, useRouter } from './lib/router.tsx';
import { Navbar } from './components/Navbar.tsx';
import { Footer } from './components/Footer.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { ConsentBanner } from './components/ConsentBanner.tsx';
import { AdSenseAutoAds } from './components/AdSenseSlot.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { StorePage } from './pages/StorePage.tsx';
import { ProductDetailsPage } from './pages/ProductDetailsPage.tsx';
import { CheckoutPage } from './pages/CheckoutPage.tsx';
import { OrderStatusPage } from './pages/OrderStatusPages.tsx';
import { OrdersPage } from './pages/OrdersPage.tsx';
import { FreeResourcesPage } from './pages/FreeResourcesPage.tsx';
import { BlogArticlePage, BlogPage } from './pages/BlogPage.tsx';
import {
  AboutPage,
  ContactPage,
  LegalPage,
  NotFoundPage,
} from './pages/AboutContactLegalPages.tsx';
import { AdminPage } from './pages/AdminPage.tsx';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#07090F] text-white flex flex-col items-center justify-center p-6 text-center">
          <h1 className="font-display text-2xl font-bold">Something went wrong</h1>
          <p className="mt-2 text-sm text-slate-400">
            Please refresh the page to continue browsing REHAN DIGITAL.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white"
          >
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function RouteView() {
  const { path } = useRouter();
  const cleanPath = path.length > 1 ? path.replace(/\/+$/, '') : path;

  if (cleanPath === '/') return <HomePage />;
  if (cleanPath === '/store') return <StorePage />;
  if (cleanPath === '/free-resources') return <FreeResourcesPage />;
  if (cleanPath === '/blog') return <BlogPage />;
  if (cleanPath === '/orders') return <OrdersPage />;
  if (cleanPath === '/about') return <AboutPage />;
  if (cleanPath === '/contact') return <ContactPage />;
  if (cleanPath === '/privacy-policy') {
    return <LegalPage docKey="privacy" title="Privacy Policy" path="/privacy-policy" />;
  }
  if (cleanPath === '/terms-and-conditions') {
    return (
      <LegalPage
        docKey="terms"
        title="Terms and Conditions"
        path="/terms-and-conditions"
      />
    );
  }
  if (cleanPath === '/refund-policy') {
    return <LegalPage docKey="refund" title="Refund Policy" path="/refund-policy" />;
  }
  if (cleanPath === '/disclaimer') {
    return <LegalPage docKey="disclaimer" title="Disclaimer" path="/disclaimer" />;
  }
  if (cleanPath === '/admin' || cleanPath === '/admin/login') return <AdminPage />;

  const productMatch = cleanPath.match(/^\/product\/([^/]+)$/);
  if (productMatch) return <ProductDetailsPage slug={decodeURIComponent(productMatch[1])} />;

  const checkoutMatch = cleanPath.match(/^\/checkout\/([^/]+)$/);
  if (checkoutMatch) return <CheckoutPage slug={decodeURIComponent(checkoutMatch[1])} />;

  const blogMatch = cleanPath.match(/^\/blog\/([^/]+)$/);
  if (blogMatch) return <BlogArticlePage slug={decodeURIComponent(blogMatch[1])} />;

  const orderMatch = cleanPath.match(/^\/order\/([^/]+)\/(pending|success|rejected)$/);
  if (orderMatch) {
    return (
      <OrderStatusPage
        orderCode={decodeURIComponent(orderMatch[1])}
        expectedView={orderMatch[2] as 'pending' | 'success' | 'rejected'}
      />
    );
  }

  return <NotFoundPage />;
}

function AppShell() {
  const { path } = useRouter();
  const cleanPath = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const isPrivateAdminRoute = cleanPath === '/admin' || cleanPath === '/admin/login';

  if (isPrivateAdminRoute) {
    return (
      <div className="flex min-h-screen flex-col bg-[#07090F] text-[#F8FAFC]">
        <main className="flex-1">
          <AdminPage />
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#07090F] text-[#F8FAFC]">
      <AdSenseAutoAds />
      <Navbar />
      <main className="flex-1">
        <RouteView />
      </main>
      <Footer />
      <AuthModal />
      <ConsentBanner />
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <RouterProvider>
        <AuthProvider>
          <ConsentProvider>
            <AppShell />
          </ConsentProvider>
        </AuthProvider>
      </RouterProvider>
    </AppErrorBoundary>
  );
}
