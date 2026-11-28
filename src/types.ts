export type UserRole = 'customer' | 'admin';

export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string;
  sort_order: number;
}

export interface Product {
  id: number;
  title: string;
  slug: string;
  category_id: number;
  category_name: string;
  category_slug: string;
  description: string;
  whats_included: string[];
  preview_summary: string;
  price_inr: number;
  image_url: string;
  is_featured: boolean;
  is_bestseller: boolean;
  is_coming_soon?: boolean;
  created_at: string;
}

const COMING_SOON_SLUGS = new Set([
  'rehan-digital-all-access-studio-bundle',
  'dark-studio-viral-reels-archive',
]);

export function isProductComingSoon(
  product: Pick<Product, 'slug' | 'is_coming_soon'> | null | undefined
): boolean {
  if (!product) return false;
  return Boolean(product.is_coming_soon) || COMING_SOON_SLUGS.has(product.slug);
}

export interface AdminProduct extends Product {
  is_active: boolean;
  download_url?: string;
  has_download_url?: boolean;
  bundle_filename?: string;
  has_bundle_zip?: boolean;
  delivery_notes: string;
}

export interface Review {
  id: number;
  customer_name: string;
  rating: number;
  comment: string;
  created_at: string;
  product_title?: string;
  product_slug?: string;
}

export type OrderStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface Order {
  id: number;
  order_code: string;
  product_id: number;
  product_title_snapshot: string;
  amount_inr: number;
  customer_name: string;
  customer_email: string;
  utr_number: string;
  screenshot_filename?: string;
  status: OrderStatus;
  admin_note: string;
  reviewed_at: string | null;
  download_count: number;
  created_at: string;
  product_slug?: string;
  product_image?: string;
  whats_included?: string[];
  canDownload?: boolean;
  hasReviewed?: boolean;
}

export interface PaymentConfig {
  upiId: string;
  hasQrCode: boolean;
  qrUrl: string | null;
  paymentInstructions: string;
  paymentProcessingActive: boolean;
}

export interface AdminSetupState {
  product: {
    id: number;
    title: string;
    slug: string;
    category_id: number;
    category_name: string;
    description: string;
    price_inr: number;
    image_url: string;
    is_active: boolean;
    download_url: string;
    has_download_url: boolean;
    bundle_filename: string;
    has_bundle_zip: boolean;
    delivery_notes: string;
  } | null;
  payment: PaymentConfig;
}

export interface FreeResource {
  id: number;
  title: string;
  slug: string;
  description: string;
  category_label: string;
  image_url: string;
  download_url?: string;
  is_active?: number;
  created_at: string;
}

export interface BlogPost {
  id: number;
  title: string;
  slug: string;
  category: string;
  excerpt: string;
  content?: string;
  featured_image: string;
  seo_title: string;
  seo_description: string;
  author: string;
  published_at: string;
  is_published?: number;
}

export interface StoreBootstrap {
  site: {
    name: string;
    tagline: string;
    contactEmail: string;
  };
  adsense: {
    enabled: boolean;
    autoAdsEnabled: boolean;
    publisherId: string;
    slotHome: string;
    slotBlog: string;
    slotArticle: string;
    slotSidebar: string;
  };
  pages: {
    about: string;
    privacy: string;
    terms: string;
    refund: string;
    disclaimer: string;
  };
  categories: Category[];
}
