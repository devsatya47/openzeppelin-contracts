export type Role = 'buyer' | 'seller' | 'subadmin' | 'superadmin';

export type User = {
  id: number;
  email: string;
  name: string;
  role: Role;
  country: string;
  permissions: string[];
  gallery: { id: number; name: string; slug: string; status: GalleryStatus } | null;
  /** False for accounts created with Google/Facebook that haven't chosen a password yet. */
  passwordSet: boolean;
  connected: { google: boolean; facebook: boolean };
};

export type GalleryStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export type Media = { id?: number; kind: 'image' | 'video'; url: string; thumbUrl: string; width: number | null; height: number | null };

export type ListingStatus = 'draft' | 'active' | 'hidden' | 'reserved' | 'sold' | 'archived';

export type Listing = {
  id: number;
  slug: string;
  title: string;
  artist: string;
  year: number | null;
  medium: string;
  description: string;
  widthCm: number | null;
  heightCm: number | null;
  depthCm: number | null;
  priceCents: number;
  currency: string;
  shippingDomesticCents: number;
  shippingInternationalCents: number;
  originCountry: string;
  provenance: string;
  edition: string;
  certificateOfAuthenticity: boolean;
  status: ListingStatus;
  featured: boolean;
  /** Price is not shown publicly (priceCents is 0); collectors send an enquiry instead. */
  priceOnRequest: boolean;
  sortOrder: number;
  views: number;
  categoryId: number;
  galleryId: number;
  createdAt: string;
  cover: Media | null;
  gallery: { id: number; name: string; slug: string; location?: string; showcase?: boolean } | null;
  category: { id: number; name: string; slug: string } | null;
};

export type ListingDetail = Listing & {
  media: Media[];
  categoryPath: { id: number; name: string; slug: string }[];
  gallery: { id: number; name: string; slug: string; tagline: string; location: string; showcase?: boolean; rating: number | null; reviewCount: number };
  isOwner: boolean;
};

export type Category = { id: number; name: string; slug: string; description?: string; count?: number; children: Category[] };

export type GallerySummary = {
  id: number;
  showcase?: boolean;
  name: string;
  slug: string;
  tagline: string;
  location: string;
  coverUrl: string | null;
  featured: boolean;
  listingCount: number;
  rating: number | null;
};

export type OrderStatus = 'pending' | 'in_escrow' | 'dispatched' | 'delivered' | 'released' | 'disputed' | 'refunded' | 'cancelled';

export type OrderAction =
  | 'pay'
  | 'cancel'
  | 'dispatch'
  | 'confirm_delivery'
  | 'release'
  | 'dispute'
  | 'decline'
  | 'resolve_release'
  | 'resolve_refund';

export type ShippingAddress = { fullName: string; line1: string; line2?: string; city: string; region?: string; postalCode: string; country: string };

export type Order = {
  id: number;
  reference: string;
  buyerId: number;
  listingId: number;
  galleryId: number;
  priceCents: number;
  shippingCents: number;
  totalCents: number;
  commissionCents: number;
  transferFeeCents: number;
  currency: string;
  shippingRegion: 'domestic' | 'international';
  shippingAddress: ShippingAddress;
  status: OrderStatus;
  carrier: string | null;
  trackingNumber: string | null;
  createdAt: string;
  updatedAt: string;
  listing: Listing | null;
};

export type OrderDetail = Order & {
  trackingUrl: string | null;
  gallery: { id: number; name: string; slug: string };
  buyer: { id: number; name: string; email: string };
  events: { id: number; status: OrderStatus; note: string | null; createdAt: string; actor: string | null }[];
  ledger: { id: number; type: 'hold' | 'release' | 'refund' | 'commission'; amountCents: number; reference: string; createdAt: string }[];
  dispute: { id: number; reason: string; status: string; resolution: string | null; createdAt: string } | null;
  review: { rating: number; body: string } | null;
  roles: ('buyer' | 'seller' | 'admin')[];
  actions: OrderAction[];
  canReview: boolean;
};

export type Balance = { releasedCents: number; inEscrowCents: number; withdrawnCents: number; availableCents: number };

export type Question = { id: number; body: string; answer: string | null; answeredAt?: string | null; createdAt: string; asker: string };

export type Tour = {
  id: number;
  title: string;
  slug: string;
  city: string;
  country: string;
  startDate: string;
  endDate: string;
  priceCents: number;
  currency: string;
  seats: number;
  seatsLeft: number;
  summary: string;
  itinerary: string;
  included: string;
  excluded: string;
  terms: string;
  media: Media[];
  status: 'draft' | 'pending' | 'approved' | 'rejected' | 'cancelled';
  reviewNote?: string | null;
  /** Per person: organiser's price (paid at the destination), Curated Art's fee (paid now), and the total. */
  organiserPriceCents: number;
  feeCents: number;
  totalCents: number;
  organiser: { name: string; bio?: string; country?: string; phone?: string; email?: string } | null;
};

export type TourBooking = {
  id: number;
  reference: string;
  tourId: number;
  seats: number;
  tourPriceCents: number;
  feeCents: number;
  currency: string;
  phone: string;
  message: string;
  status: 'pending_payment' | 'requested' | 'confirmed' | 'declined' | 'cancelled' | 'expired';
  createdAt: string;
};

export type ArtEvent = {
  id: number;
  title: string;
  slug: string;
  type: 'fair' | 'expo' | 'biennale' | 'exhibition' | 'festival' | 'auction' | 'other';
  host: string;
  venue: string;
  city: string;
  country: string;
  startDate: string;
  endDate: string;
  website: string;
  ticketInfo: string;
  description: string;
  imageUrl: string | null;
  imageThumbUrl: string | null;
  status?: 'pending' | 'approved' | 'rejected';
  reviewNote?: string | null;
};

export type CourseLevel = 'beginner' | 'intermediate' | 'advanced' | 'all';
export type Course = {
  id: number;
  title: string;
  slug: string;
  subtitle: string;
  description: string;
  level: CourseLevel;
  priceCents: number;
  currency: string;
  coverUrl: string | null;
  coverThumbUrl: string | null;
  status: 'draft' | 'pending' | 'approved' | 'rejected' | 'unpublished';
  reviewNote?: string | null;
  teacher: { name: string; slug: string; bio?: string; location?: string };
  lessonCount?: number;
  totalSeconds?: number;
  students?: number;
};
export type LessonOutline = { id: number; title: string; description: string; position: number; durationSeconds: number; preview: boolean; hasVideo: boolean };
export type TeacherLesson = { id: number; title: string; description: string; position: number; durationSeconds: number; preview: boolean; videoId: string | null; videoStatus: 'none' | 'uploading' | 'processing' | 'ready' | 'failed' };
