import { Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { useAuth } from './lib/auth';
import { lazyPage } from './lib/lazy';
import Home from './pages/Home';
import Catalog from './pages/Catalog';
import ListingPage from './pages/ListingPage';
import NotFound from './pages/NotFound';

const GalleryPage = lazyPage(() => import('./pages/GalleryPage'));
const Galleries = lazyPage(() => import('./pages/Galleries'));
const Login = lazyPage(() => import('./pages/Login'));
const AuthComplete = lazyPage(() => import('./pages/AuthComplete'));
const ForgotPassword = lazyPage(() => import('./pages/ForgotPassword'));
const Tours = lazyPage(() => import('./pages/tours/Tours'));
const Events = lazyPage(() => import('./pages/events/Events'));
const LearnersHub = lazyPage(() => import('./pages/learn/LearnersHub'));
const CoursePage = lazyPage(() => import('./pages/learn/CoursePage'));
const MyLearning = lazyPage(() => import('./pages/learn/MyLearning'));
const CourseEditor = lazyPage(() => import('./pages/vendor/CourseEditor'));
const EventPage = lazyPage(() => import('./pages/events/EventPage'));
const SubmitEvent = lazyPage(() => import('./pages/events/SubmitEvent'));
const TourPage = lazyPage(() => import('./pages/tours/TourPage'));
const MyTourBookings = lazyPage(() => import('./pages/tours/MyTourBookings'));
const Organiser = lazyPage(() => import('./pages/tours/Organiser'));
const TourEditor = lazyPage(() => import('./pages/tours/TourEditor'));
const ResetPassword = lazyPage(() => import('./pages/ResetPassword'));
const Register = lazyPage(() => import('./pages/Register'));
const Checkout = lazyPage(() => import('./pages/Checkout'));
const Orders = lazyPage(() => import('./pages/account/Orders'));
const OrderPage = lazyPage(() => import('./pages/account/OrderPage'));
const Settings = lazyPage(() => import('./pages/account/Settings'));
const Sell = lazyPage(() => import('./pages/Sell'));
const VendorDashboard = lazyPage(() => import('./pages/vendor/VendorDashboard'));
const ListingEditor = lazyPage(() => import('./pages/vendor/ListingEditor'));
const AdminDashboard = lazyPage(() => import('./pages/admin/AdminDashboard'));
const LegalPage = lazyPage(() => import('./pages/legal/LegalPage'));
const Contact = lazyPage(() => import('./pages/Contact'));

/** Client-side guard. The API enforces the same permissions server-side. */
function Guard({ permission, children }: { permission?: string; children: ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Spinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (permission && !user.permissions.includes(permission)) return <NotFound forbidden />;
  return <>{children}</>;
}

export function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="gallery" element={<Catalog />} />
          <Route path="listing/:slug" element={<ListingPage />} />
          <Route path="galleries" element={<Galleries />} />
          <Route path="galleries/:slug" element={<GalleryPage />} />
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Register />} />
          <Route path="auth/complete" element={<AuthComplete />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="reset-password" element={<ResetPassword />} />
          <Route path="sell" element={<Sell />} />
          <Route path="tours" element={<Tours />} />
          <Route path="events" element={<Events />} />
          <Route path="learn" element={<LearnersHub />} />
          <Route path="learn/:slug" element={<CoursePage />} />
          <Route path="account/courses" element={<Guard><MyLearning /></Guard>} />
          <Route path="vendor/courses/new" element={<Guard permission="listing:manage"><CourseEditor /></Guard>} />
          <Route path="vendor/courses/:id" element={<Guard permission="listing:manage"><CourseEditor /></Guard>} />
          <Route path="events/submit" element={<Guard><SubmitEvent /></Guard>} />
          <Route path="events/:slug" element={<EventPage />} />
          <Route path="tours/bookings" element={<Guard><MyTourBookings /></Guard>} />
          <Route path="tours/:slug" element={<TourPage />} />
          <Route path="organiser" element={<Guard><Organiser /></Guard>} />
          <Route path="organiser/tours/new" element={<Guard><TourEditor /></Guard>} />
          <Route path="organiser/tours/:id" element={<Guard><TourEditor /></Guard>} />
          <Route path="checkout/:listingId" element={<Guard permission="order:create"><Checkout /></Guard>} />
          <Route path="account/orders" element={<Guard><Orders /></Guard>} />
          <Route path="account/settings" element={<Guard><Settings /></Guard>} />
          <Route path="orders/:id" element={<Guard><OrderPage /></Guard>} />
          <Route path="vendor" element={<Guard permission="listing:manage"><VendorDashboard /></Guard>} />
          <Route path="vendor/listings/new" element={<Guard permission="listing:manage"><ListingEditor /></Guard>} />
          <Route path="vendor/listings/:id" element={<Guard permission="listing:manage"><ListingEditor /></Guard>} />
          <Route path="admin" element={<Guard permission="admin:access"><AdminDashboard /></Guard>} />
          <Route path="legal/:doc" element={<LegalPage />} />
          <Route path="contact" element={<Contact />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
