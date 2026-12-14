import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ChangeEvent } from 'react'
import { api, getApiErrorMessage } from '../services/api'

type Category = { id: number; name: string }
type Product = {
  id: number
  categoryId: number
  name: string
  price: string | number
  imageUrl: string | null
  isAvailable: boolean
  category?: Category
}
type CartItem = Product & { quantity: number; note: string }
type OrderItem = {
  id: number
  quantity: number
  price: string | number
  note: string | null
  product?: Pick<Product, 'name'>
}
type Order = {
  id: number
  orderNumber: number
  totalAmount: string | number
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED'
  orderType: 'EAT_IN' | 'TAKE_AWAY'
  paymentMethod: 'CASH' | 'TRANSFER'
  createdAt: string
  items: OrderItem[]
}
type CreateOrderResponse = Order
type Receipt = { order: Order; items: CartItem[]; paid: number | null; change: number }

const money = (value: string | number) =>
  `${new Intl.NumberFormat('vi-VN').format(Number(value))}đ`

const vietQrUrl = (amount: number, description: string) => {
  const bankId = '970436'
  const accountNo = '1013080209'
  const template = 'MEnMt0S'
  const accountName = 'BUI VAN THIEN'

  const params = new URLSearchParams({
    amount: String(Math.round(amount)),
    addInfo: description,
    accountName,
  })

  return `https://img.vietqr.io/image/${bankId}-${accountNo}-${template}.jpg?${params.toString()}`
}

function ProductImage({ product }: { product: Product }) {
  if (product.imageUrl) {
    return <img src={product.imageUrl} alt={product.name} className="h-full w-full object-cover" />
  }
  return <span className="text-5xl">🍽️</span>
}

export default function POSPage() {
  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null)
  const [cart, setCart] = useState<CartItem[]>([])
  const [orderType, setOrderType] = useState<'EAT_IN' | 'TAKE_AWAY'>('EAT_IN')
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'TRANSFER'>('CASH')
  const [showOrders, setShowOrders] = useState(false)
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [successNumber, setSuccessNumber] = useState<number | null>(null)
  const [cashReceived, setCashReceived] = useState('')
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loggingIn, setLoggingIn] = useState(false)

  const loadMenu = useCallback(async () => {
    try {
      setLoading(true)
      const [categoryResponse, productResponse] = await Promise.all([
        api.get<Category[]>('/categories'),
        api.get<Product[]>('/products'),
      ])
      setCategories(categoryResponse.data)
      setProducts(productResponse.data)
    } catch {
      setError('Không thể tải thực đơn. Hãy kiểm tra backend và địa chỉ frontend.')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadOrders = useCallback(async () => {
    if (!localStorage.getItem('accessToken')) {
      setOrders([])
      return
    }

    try {
      const response = await api.get<Order[]>('/orders/today')
      setOrders(response.data)
    } catch {
      setError('Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại để xem đơn hàng.')
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMenu()
      void loadOrders()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadMenu, loadOrders])

  const visibleProducts = useMemo(
    () => products.filter((product) => selectedCategory === null || product.category?.id === selectedCategory || product.categoryId === selectedCategory),
    [products, selectedCategory],
  )
  const total = cart.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0)
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0)
  const received = Number(cashReceived) || 0
  const change = Math.max(0, received - total)
  const canPay = cart.length > 0 && !submitting
  const nextOrderNumber = orders.reduce(
    (maximum, order) => Math.max(maximum, order.orderNumber),
    0,
  ) + 1
  const paymentDescription = `THANH TOAN DON ${nextOrderNumber}`

  const addProduct = (product: Product) => {
    setCart((current) => {
      const found = current.find((item) => item.id === product.id)
      return found
        ? current.map((item) => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item)
        : [...current, { ...product, quantity: 1, note: '' }]
    })
  }

  const updateQuantity = (id: number, amount: number) => {
    setCart((current) => current.flatMap((item) => {
      if (item.id !== id) return [item]
      const quantity = item.quantity + amount
      return quantity > 0 ? [{ ...item, quantity }] : []
    }))
  }

  const updateNote = (id: number, event: ChangeEvent<HTMLInputElement>) => {
    setCart((current) => current.map((item) => item.id === id ? { ...item, note: event.target.value } : item))
  }

  const submitOrder = async () => {
    if (!cart.length) return
    if (!localStorage.getItem('accessToken')) {
      setError('Bạn cần đăng nhập trước khi thanh toán.')
      return
    }
    if (paymentMethod === 'CASH' && cashReceived !== '' && received < total) {
      setCashReceived('')
      setError('Tiền khách đưa chưa đủ.')
      return
    }
    try {
      setSubmitting(true)
      setError('')
      const response = await api.post<CreateOrderResponse>('/orders/checkout', {
        order_type: orderType,
        payment_method: paymentMethod,
        items: cart.map((item) => ({
          product_id: item.id,
          quantity: item.quantity,
          ...(item.note ? { note: item.note } : {}),
        })),
      })
      const paid = paymentMethod === 'CASH' && received > 0 ? received : null
      setReceipt({ order: response.data, items: cart, paid, change: paymentMethod === 'CASH' ? change : 0 })
      setSuccessNumber(response.data.orderNumber)
      setCart([])
      setCashReceived('')
      await loadOrders()
    } catch (requestError) {
      if (requestError && typeof requestError === 'object' && 'response' in requestError) {
        const response = (requestError as {
          response?: { status?: number; data?: { message?: string | string[] } }
        }).response
        const status = response?.status
        setError(status === 401
          ? 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.'
          : getApiErrorMessage(requestError, 'Thanh toán thất bại. Vui lòng kiểm tra món ăn và thử lại.'))
      } else {
        setError('Thanh toán thất bại. Vui lòng kiểm tra món ăn và thử lại.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const login = async () => {
    try {
      setLoggingIn(true)
      setError('')
      const response = await api.post<{ accessToken: string; user: { username: string; fullName: string; role: 'CASHIER' | 'ADMIN' } }>('/auth/login', {
        username,
        password,
      })
      localStorage.setItem('accessToken', response.data.accessToken)
      localStorage.setItem('authUser', JSON.stringify(response.data.user ?? { username, role: 'CASHIER' }))
      window.dispatchEvent(new Event('auth-changed'))
      setPassword('')
      await loadOrders()
    } catch {
      localStorage.removeItem('accessToken')
      setError('Tên đăng nhập hoặc mật khẩu không đúng.')
    } finally {
      setLoggingIn(false)
    }
  }

  const completeOrder = async (id: number) => {
    try {
      await api.patch(`/orders/${id}/status`, { status: 'COMPLETED' })
      await loadOrders()
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, 'Không thể cập nhật trạng thái đơn hàng.'))
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-[1500px] p-5">
        <div className="mb-5 flex justify-end print:hidden"><button onClick={() => setShowOrders(true)} className="rounded-xl bg-orange-50 px-4 py-2 text-sm font-bold text-orange-600">Đơn hàng hôm nay ({orders.length})</button></div>
        {error && <div className="mb-4 flex justify-between rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">{error}<button onClick={() => setError('')}>×</button></div>}
        <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
          <section>
            <div className="mb-5 flex items-end justify-between"><div><p className="text-sm font-bold text-orange-500">Bán hàng tại quầy</p><h1 className="text-3xl font-black">Thực đơn</h1></div><button onClick={() => void loadMenu()} className="text-sm font-bold text-slate-500 hover:text-orange-500">↻ Làm mới</button></div>
            <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
              <button onClick={() => setSelectedCategory(null)} className={`shrink-0 rounded-xl px-4 py-3 text-sm font-bold ${selectedCategory === null ? 'bg-orange-500 text-white' : 'bg-white text-slate-500'}`}>Tất cả</button>
              {categories.map((category) => <button key={category.id} onClick={() => setSelectedCategory(category.id)} className={`shrink-0 rounded-xl px-4 py-3 text-sm font-bold ${selectedCategory === category.id ? 'bg-orange-500 text-white' : 'bg-white text-slate-500'}`}>{category.name}</button>)}
            </div>
            {loading ? <p className="py-16 text-center text-slate-400">Đang tải thực đơn...</p> : <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
              {visibleProducts.map((product) => <article key={product.id} className="overflow-hidden rounded-2xl bg-white p-3 shadow-sm">
                <div className="flex h-36 items-center justify-center overflow-hidden rounded-xl bg-orange-50"><ProductImage product={product} /></div>
                <h2 className="mt-3 min-h-10 text-sm font-bold">{product.name}</h2>
                <div className="mt-3 flex items-center justify-between"><strong className="text-orange-500">{money(product.price)}</strong><button disabled={!product.isAvailable} onClick={() => addProduct(product)} className="rounded-lg bg-orange-100 px-3 py-2 text-sm font-bold text-orange-600 disabled:cursor-not-allowed disabled:opacity-40">{product.isAvailable ? 'Thêm' : 'Hết hàng'}</button></div>
              </article>)}
            </div>}
          </section>

          <aside className="flex min-h-[650px] flex-col rounded-2xl bg-white p-5 shadow-sm">
            <div className="flex justify-between border-b pb-4"><div><h2 className="text-xl font-black">Giỏ hàng</h2><p className="text-xs text-slate-400">{itemCount} món đã chọn</p></div><button onClick={() => setCart([])} className="text-xs font-bold text-red-400">Xóa tất cả</button></div>
            <div className="flex-1 space-y-4 overflow-auto py-5">
              {!cart.length ? <div className="py-20 text-center text-slate-400"><p className="text-5xl">🛒</p><p className="mt-3 font-bold">Giỏ hàng đang trống</p></div> : cart.map((item) => <div key={item.id} className="border-b pb-4">
                <div className="flex gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-orange-50"><ProductImage product={item} /></div><div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><p className="truncate text-sm font-bold">{item.name}</p><strong className="text-sm">{money(Number(item.price) * item.quantity)}</strong></div><div className="mt-2 flex items-center justify-between"><div className="flex items-center gap-2"><button onClick={() => updateQuantity(item.id, -1)} className="h-7 w-7 rounded-lg bg-slate-100">−</button><span className="w-5 text-center text-sm font-bold">{item.quantity}</span><button onClick={() => updateQuantity(item.id, 1)} className="h-7 w-7 rounded-lg bg-slate-100">+</button></div><button onClick={() => setCart((current) => current.filter((entry) => entry.id !== item.id))} className="text-xs text-red-400">Xóa</button></div></div></div>
                <input value={item.note} onChange={(event) => updateNote(item.id, event)} placeholder="Ghi chú món..." className="mt-3 w-full rounded-lg bg-slate-50 px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-orange-200" />
              </div>)}
            </div>
            <div className="border-t pt-4"><div className="mb-4 flex justify-between text-lg font-black"><span>Tổng cộng</span><span className="text-orange-500">{money(total)}</span></div>
              <div className="mb-4 space-y-3">
                <section className="rounded-xl border border-slate-200 bg-white p-3">
                  <h3 className="text-sm font-bold">Hình thức nhận món</h3>
                  <p className="mt-0.5 text-xs text-slate-400">Chọn cách khách nhận món</p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {([['EAT_IN', 'Ăn tại chỗ'], ['TAKE_AWAY', 'Mang đi']] as const).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setOrderType(value)}
                        aria-pressed={orderType === value}
                        className={`min-h-12 rounded-lg border px-2 text-sm font-bold transition ${orderType === value ? 'border-orange-500 bg-orange-50 text-orange-600' : 'border-slate-200 text-slate-500 hover:border-orange-200'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </section>
                <section className="rounded-xl border border-slate-200 bg-white p-3">
                  <h3 className="text-sm font-bold">Phương thức thanh toán</h3>
                  <p className="mt-0.5 text-xs text-slate-400">Chọn cách khách thanh toán</p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {([['CASH', 'Tiền mặt'], ['TRANSFER', 'Chuyển khoản']] as const).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setPaymentMethod(value)}
                        aria-pressed={paymentMethod === value}
                        className={`min-h-12 rounded-lg border px-2 text-sm font-bold transition ${paymentMethod === value ? 'border-orange-500 bg-orange-50 text-orange-600' : 'border-slate-200 text-slate-500 hover:border-orange-200'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </section>
              </div>
              {paymentMethod === 'CASH' ? <div className="mb-4 rounded-xl bg-slate-50 p-3"><label className="text-sm font-bold">Tiền khách đưa <span className="font-normal text-slate-400"></span><input type="number" min={0} value={cashReceived} onChange={(event) => setCashReceived(event.target.value)} placeholder="Nhập nếu cần tính tiền thừa" className="mt-2 w-full rounded-lg border bg-white px-3 py-2 outline-none focus:border-orange-400" /></label><div className="mt-2 flex flex-wrap gap-2">{[20000, 50000, 100000, 200000, 500000].map((amount) => <button type="button" key={amount} onClick={() => setCashReceived(String(amount))} className="rounded-lg bg-white px-2 py-1 text-xs font-bold text-slate-600">+{money(amount)}</button>)}</div><p className="mt-3 flex justify-between text-sm font-bold"><span>Tiền thừa trả khách</span><span className={received >= total ? 'text-emerald-600' : 'text-slate-400'}>{received >= total ? money(change) : '—'}</span></p></div> : <div className="mb-4 rounded-xl bg-slate-50 p-3"><p className="text-sm font-bold">Quét mã VietQR để thanh toán</p><img src={vietQrUrl(total, paymentDescription)} alt={`VietQR ${money(total)}`} className="mx-auto mt-2 h-44 w-44 rounded-lg object-cover" /><div className="mt-3 space-y-1 text-xs text-slate-600"><p className="flex justify-between"><span>Số tiền</span><strong>{money(total)}</strong></p><p className="flex justify-between gap-3"><span>Nội dung</span><strong>{paymentDescription}</strong></p></div></div>}
              <button disabled={!cart.length || submitting || !canPay} onClick={() => void submitOrder()} className="w-full rounded-xl bg-orange-500 py-4 font-black text-white shadow-lg shadow-orange-200 disabled:opacity-40">{submitting ? 'Đang thanh toán...' : 'Thanh toán'}</button>
            </div>
          </aside>
        </div>
      </div>

      {!localStorage.getItem('accessToken') && <div className="fixed inset-0 z-10 flex items-center justify-center bg-slate-900/20 p-4"><form onSubmit={(event) => { event.preventDefault(); void login() }} className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"><h2 className="text-xl font-black">Đăng nhập thu ngân</h2><p className="mt-1 text-sm text-slate-500">Đăng nhập để thanh toán và quản lý đơn hàng.</p><input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Tên đăng nhập" required className="mt-5 w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-orange-400" /><input value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mật khẩu" type="password" required className="mt-3 w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-orange-400" /><button disabled={loggingIn} className="mt-4 w-full rounded-xl bg-orange-500 py-3 font-black text-white disabled:opacity-50">{loggingIn ? 'Đang đăng nhập...' : 'Đăng nhập'}</button></form></div>}

      {showOrders && <div className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setShowOrders(false)}><div className="max-h-[85vh] w-full max-w-3xl overflow-auto rounded-2xl bg-white p-5" onClick={(event) => event.stopPropagation()}><div className="mb-5 flex justify-between"><h2 className="text-xl font-black">Đơn hàng trong ngày</h2><button onClick={() => setShowOrders(false)} className="text-2xl text-slate-400">×</button></div>{!orders.length ? <p className="py-10 text-center text-slate-400">Chưa có đơn hàng.</p> : <div className="space-y-3">{orders.map((order) => <div key={order.id} role="button" tabIndex={0} onClick={() => setSelectedOrder(order)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') setSelectedOrder(order) }} className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4 text-left transition hover:bg-orange-50"><div><p className="font-black">Mã đơn #{order.orderNumber}</p><p className="text-xs text-slate-400">{new Date(order.createdAt).toLocaleString('vi-VN')} · {money(order.totalAmount)}</p><p className="mt-1 text-xs font-bold text-orange-500">Nhấn để xem chi tiết</p></div><div className="flex items-center gap-3"><span className={`rounded-full px-3 py-1 text-xs font-bold ${order.status === 'PENDING' ? 'bg-amber-100 text-amber-700' : order.status === 'COMPLETED' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{order.status}</span>{order.status === 'PENDING' && <button onClick={(event) => { event.stopPropagation(); void completeOrder(order.id) }} className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-white">Hoàn thành</button>}</div></div>)}</div>}</div></div>}
      {selectedOrder && <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setSelectedOrder(null)}><div className="max-h-[85vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-6 shadow-xl" onClick={(event) => event.stopPropagation()}><div className="mb-5 flex items-center justify-between"><div><p className="text-sm font-bold text-orange-500">Chi tiết đơn hàng</p><h2 className="text-2xl font-black">Mã đơn #{selectedOrder.orderNumber}</h2></div><button onClick={() => setSelectedOrder(null)} className="text-2xl text-slate-400">×</button></div><div className="mb-5 grid grid-cols-2 gap-3 text-sm"><div><p className="text-slate-400">Thời gian</p><p className="font-bold">{new Date(selectedOrder.createdAt).toLocaleString('vi-VN')}</p></div><div><p className="text-slate-400">Trạng thái</p><p className="font-bold">{selectedOrder.status}</p></div><div><p className="text-slate-400">Loại đơn</p><p className="font-bold">{selectedOrder.orderType === 'EAT_IN' ? 'Ăn tại chỗ' : 'Mang đi'}</p></div><div><p className="text-slate-400">Thanh toán</p><p className="font-bold">{selectedOrder.paymentMethod === 'CASH' ? 'Tiền mặt' : 'Chuyển khoản'}</p></div></div><div className="divide-y rounded-xl bg-slate-50 px-4">{selectedOrder.items.map((item) => <div key={item.id} className="flex items-start justify-between gap-4 py-3"><div><p className="font-bold">{item.product?.name ?? `Món #${item.id}`}</p><p className="text-xs text-slate-500">{item.quantity} × {money(item.price)}{item.note ? ` · ${item.note}` : ''}</p></div><p className="font-bold">{money(Number(item.price) * item.quantity)}</p></div>)}</div><div className="mt-5 flex justify-between border-t pt-4 text-lg font-black"><span>Tổng cộng</span><span className="text-orange-500">{money(selectedOrder.totalAmount)}</span></div>{selectedOrder.status === 'PENDING' && <button onClick={() => { void completeOrder(selectedOrder.id); setSelectedOrder(null) }} className="mt-5 w-full rounded-xl bg-emerald-500 py-3 font-black text-white">Hoàn thành đơn</button>}</div></div>}
      {successNumber !== null && <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/40 p-4 print:hidden"><div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-xl"><p className="text-5xl">✓</p><h2 className="mt-4 text-2xl font-black">Thanh toán thành công</h2><p className="mt-2 text-slate-500">Số thứ tự của bạn là</p><p className="my-3 text-5xl font-black text-orange-500">#{successNumber}</p><div className="flex gap-2"><button onClick={() => window.print()} className="flex-1 rounded-xl border border-orange-500 py-3 font-bold text-orange-600">In Hóa Đơn</button><button onClick={() => setSuccessNumber(null)} className="flex-1 rounded-xl bg-orange-500 py-3 font-bold text-white">Đóng</button></div></div></div>}
      {receipt && <div className="receipt-print hidden">
        <header>
          <h1>CĂNG TIN SINH VIÊN</h1>
          <p className="receipt-subtitle">HÓA ĐƠN THANH TOÁN</p>
        </header>
        <div className="receipt-divider" />
        <section className="receipt-meta">
          <p><span>Mã đơn</span><strong>#{receipt.order.orderNumber}</strong></p>
          <p><span>Thời gian</span><strong>{new Date(receipt.order.createdAt).toLocaleString('vi-VN')}</strong></p>
          <p><span>Hình thức</span><strong>{receipt.order.orderType === 'EAT_IN' ? 'Ăn tại chỗ' : 'Mang đi'}</strong></p>
          <p><span>Thanh toán</span><strong>{receipt.order.paymentMethod === 'CASH' ? 'Tiền mặt' : 'Chuyển khoản'}</strong></p>
        </section>
        <div className="receipt-divider" />
        <table className="receipt-table">
          <thead><tr><th>Tên món</th><th>SL</th><th>Đơn giá</th><th>Thành tiền</th></tr></thead>
          <tbody>{receipt.items.map((item) => <tr key={item.id}>
            <td>{item.name}{item.note && <span className="receipt-item-note">{item.note}</span>}</td>
            <td>{item.quantity}</td>
            <td>{money(item.price)}</td>
            <td>{money(Number(item.price) * item.quantity)}</td>
          </tr>)}</tbody>
        </table>
        <div className="receipt-divider" />
        <section className="receipt-summary">
          <p className="receipt-total"><span>Tổng tiền</span><strong>{money(receipt.order.totalAmount)}</strong></p>
          {receipt.paid !== null && <>
            <p><span>Tiền khách đưa</span><strong>{money(receipt.paid)}</strong></p>
            <p><span>Tiền thừa</span><strong>{money(receipt.change)}</strong></p>
          </>}
        </section>
        <div className="receipt-divider" />
        <p className="receipt-footer">Cảm ơn quý khách!<br />Chúc quý khách ngon miệng.</p>
      </div>}
    </main>
  )
}
