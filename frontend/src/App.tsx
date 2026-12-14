import MainLayout from './components/MainLayout'
import POSPage from './pages/POSPage'
import AdminProductsPage from './pages/AdminProductsPage'
import AdminDashboardPage from './pages/AdminDashboardPage'
import AdminUsersPage from './pages/AdminUsersPage'
import AdminOrderHistoryPage from './pages/AdminOrderHistoryPage'
import AdminInventoryPage from './pages/AdminInventoryPage'

export default function App() {
  const page = window.location.pathname === '/admin/dashboard'
    ? <AdminDashboardPage />
    : window.location.pathname === '/admin/products'
      ? <AdminProductsPage />
      : window.location.pathname === '/admin/users'
        ? <AdminUsersPage />
        : window.location.pathname === '/admin/orders'
          ? <AdminOrderHistoryPage />
          : window.location.pathname === '/admin/inventory'
            ? <AdminInventoryPage />
        : <POSPage />
  return <MainLayout>{page}</MainLayout>
}
