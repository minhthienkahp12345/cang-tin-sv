import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { api, getApiErrorMessage } from '../services/api'

type Ingredient = {
  id: number
  name: string
  unit: string
  stockQuantity: string
  lowStockThreshold: string
}
type Product = { id: number; name: string }
type ProductIngredient = {
  ingredientId: number
  quantity: string
  ingredient: Ingredient
}
type MovementType = 'IN' | 'OUT' | 'SALE' | 'SALE_REVERSAL'
type Movement = {
  id: number
  movementType: MovementType
  quantity: string
  note: string | null
  createdAt: string
  ingredient: Pick<Ingredient, 'name' | 'unit'>
  order: { orderNumber: number } | null
  createdBy: { fullName: string } | null
}
type Tab = 'stock' | 'recipes' | 'history'
type IngredientForm = { name: string; unit: string; low_stock_threshold: string }

const emptyIngredientForm: IngredientForm = {
  name: '',
  unit: '',
  low_stock_threshold: '0',
}

const quantity = (value: string | number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(Number(value))

const movementLabel: Record<MovementType, string> = {
  IN: 'Nhập kho',
  OUT: 'Xuất kho',
  SALE: 'Trừ theo đơn',
  SALE_REVERSAL: 'Hoàn kho khi sửa đơn',
}

export default function AdminInventoryPage() {
  const [ingredients, setIngredients] = useState<Ingredient[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [movements, setMovements] = useState<Movement[]>([])
  const [activeTab, setActiveTab] = useState<Tab>('stock')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  const [ingredientModalOpen, setIngredientModalOpen] = useState(false)
  const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null)
  const [ingredientForm, setIngredientForm] = useState<IngredientForm>(emptyIngredientForm)
  const [adjustingIngredient, setAdjustingIngredient] = useState<Ingredient | null>(null)
  const [adjustmentType, setAdjustmentType] = useState<'IN' | 'OUT'>('IN')
  const [adjustmentQuantity, setAdjustmentQuantity] = useState('')
  const [adjustmentNote, setAdjustmentNote] = useState('')

  const [selectedProductId, setSelectedProductId] = useState('')
  const [recipeLines, setRecipeLines] = useState<{ ingredientId: string; quantity: string }[]>([])
  const [recipeLoading, setRecipeLoading] = useState(false)

  const lowStockCount = useMemo(
    () => ingredients.filter((ingredient) =>
      Number(ingredient.stockQuantity) <= Number(ingredient.lowStockThreshold),
    ).length,
    [ingredients],
  )

  const loadData = useCallback(async () => {
    try {
      setLoading(true)
      const [ingredientsResponse, productsResponse, movementsResponse] = await Promise.all([
        api.get<Ingredient[]>('/inventory/ingredients'),
        api.get<Product[]>('/products'),
        api.get<Movement[]>('/inventory/movements', { params: { limit: 100 } }),
      ])
      setIngredients(ingredientsResponse.data)
      setProducts(productsResponse.data)
      setMovements(movementsResponse.data)
      setSelectedProductId((current) => current || String(productsResponse.data[0]?.id ?? ''))
      setError('')
    } catch (requestErrorValue) {
      setError(getApiErrorMessage(requestErrorValue, 'Không thể tải dữ liệu kho nguyên liệu.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadData() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData])

  useEffect(() => {
    if (!selectedProductId) return
    let active = true
    const loadRecipe = async () => {
      try {
        setRecipeLoading(true)
        const response = await api.get<ProductIngredient[]>(
          `/inventory/products/${selectedProductId}/recipe`,
        )
        if (active) {
          setRecipeLines(response.data.map((item) => ({
            ingredientId: String(item.ingredientId),
            quantity: String(Number(item.quantity)),
          })))
        }
      } catch (requestErrorValue) {
        if (active) setError(getApiErrorMessage(requestErrorValue, 'Không thể tải định lượng món.'))
      } finally {
        if (active) setRecipeLoading(false)
      }
    }
    void loadRecipe()
    return () => { active = false }
  }, [selectedProductId])

  const openCreateIngredient = () => {
    setEditingIngredient(null)
    setIngredientForm({ ...emptyIngredientForm })
    setIngredientModalOpen(true)
  }

  const openEditIngredient = (ingredient: Ingredient) => {
    setEditingIngredient(ingredient)
    setIngredientForm({
      name: ingredient.name,
      unit: ingredient.unit,
      low_stock_threshold: String(Number(ingredient.lowStockThreshold)),
    })
    setIngredientModalOpen(true)
  }

  const saveIngredient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    try {
      setSaving(true)
      setError('')
      const payload = {
        name: ingredientForm.name,
        unit: ingredientForm.unit,
        low_stock_threshold: Number(ingredientForm.low_stock_threshold),
      }
      if (editingIngredient) {
        await api.put(`/inventory/ingredients/${editingIngredient.id}`, payload)
      } else {
        await api.post('/inventory/ingredients', payload)
      }
      setIngredientModalOpen(false)
      await loadData()
    } catch (requestErrorValue) {
      setError(getApiErrorMessage(requestErrorValue, 'Không thể lưu nguyên liệu.'))
    } finally {
      setSaving(false)
    }
  }

  const openAdjustment = (ingredient: Ingredient) => {
    setAdjustingIngredient(ingredient)
    setAdjustmentType('IN')
    setAdjustmentQuantity('')
    setAdjustmentNote('')
  }

  const saveAdjustment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!adjustingIngredient) return
    try {
      setSaving(true)
      setError('')
      await api.post(`/inventory/ingredients/${adjustingIngredient.id}/movements`, {
        type: adjustmentType,
        quantity: Number(adjustmentQuantity),
        note: adjustmentNote || undefined,
      })
      setAdjustingIngredient(null)
      await loadData()
    } catch (requestErrorValue) {
      setError(getApiErrorMessage(requestErrorValue, 'Không thể cập nhật tồn kho.'))
    } finally {
      setSaving(false)
    }
  }

  const saveRecipe = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSuccessMessage('')
    if (!selectedProductId) return
    if (recipeLines.some((line) => !line.ingredientId || Number(line.quantity) <= 0)) {
      setError('Hãy chọn nguyên liệu và nhập định lượng lớn hơn 0 cho từng dòng.')
      return
    }
    try {
      setSaving(true)
      setError('')
      await api.put(`/inventory/products/${selectedProductId}/recipe`, {
        items: recipeLines.map((line) => ({
          ingredient_id: Number(line.ingredientId),
          quantity: Number(line.quantity),
        })),
      })
      setError('')
      setSuccessMessage('Định lượng nguyên liệu đã được lưu.')
    } catch (requestErrorValue) {
      setError(getApiErrorMessage(requestErrorValue, 'Không thể lưu định lượng món.'))
    } finally {
      setSaving(false)
    }
  }

  const exportWorkbook = async () => {
    try {
      setExporting(true)
      setError('')
      const response = await api.get<Blob>('/inventory/export', { responseType: 'blob' })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'kho-nguyen-lieu.xlsx'
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (requestErrorValue) {
      setError(getApiErrorMessage(requestErrorValue, 'Không thể xuất danh sách kho.'))
    } finally {
      setExporting(false)
    }
  }

  const tabs: { value: Tab; label: string }[] = [
    { value: 'stock', label: 'Tồn kho nguyên liệu' },
    { value: 'recipes', label: 'Định lượng theo món' },
    { value: 'history', label: 'Lịch sử nhập / xuất' },
  ]

  return (
    <main className="min-h-screen bg-slate-50 p-5 text-slate-900 sm:p-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-orange-500">Quản trị viên</p>
            <h1 className="text-3xl font-black">Kho nguyên liệu</h1>
            <p className="mt-1 text-sm text-slate-500">Theo dõi tồn kho, định lượng món và lịch sử nhập xuất.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void exportWorkbook()}
              disabled={exporting}
              className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 disabled:opacity-50"
            >
              {exporting ? 'Đang xuất...' : 'Xuất Excel'}
            </button>
            <button
              onClick={openCreateIngredient}
              className="rounded-xl bg-orange-500 px-5 py-3 text-sm font-black text-white shadow-lg shadow-orange-200"
            >
              + Thêm nguyên liệu
            </button>
          </div>
        </div>

        {error && <div className="mb-4 flex justify-between rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600"><span>{error}</span><button onClick={() => setError('')}>×</button></div>}
        {successMessage && <div className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-700">{successMessage}</div>}

        <section className="mb-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <p className="text-sm font-bold text-slate-500">Tổng nguyên liệu</p>
            <p className="mt-2 text-3xl font-black">{ingredients.length}</p>
          </div>
          <div className={`rounded-2xl p-5 shadow-sm ${lowStockCount ? 'bg-amber-50' : 'bg-white'}`}>
            <p className="text-sm font-bold text-slate-500">Cần nhập thêm</p>
            <p className={`mt-2 text-3xl font-black ${lowStockCount ? 'text-amber-600' : 'text-slate-900'}`}>{lowStockCount}</p>
          </div>
        </section>

        <div className="mb-4 flex gap-2 overflow-x-auto border-b border-slate-200">
          {tabs.map((tab) => (
            <button
              key={tab.value}
              onClick={() => setActiveTab(tab.value)}
              className={`shrink-0 border-b-2 px-4 py-3 text-sm font-bold ${activeTab === tab.value ? 'border-orange-500 text-orange-600' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'stock' && <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
          <div className="border-b px-5 py-4">
            <h2 className="font-black">Danh sách nguyên liệu</h2>
            <p className="mt-1 text-xs text-slate-500">Tồn kho ban đầu bằng 0; dùng Nhập / xuất để cập nhật số lượng.</p>
          </div>
          {loading ? <p className="p-10 text-center text-slate-400">Đang tải...</p> : ingredients.length === 0 ? <p className="p-10 text-center text-slate-400">Chưa có nguyên liệu. Hãy thêm nguyên liệu để bắt đầu.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr><th className="px-5 py-4">Nguyên liệu</th><th className="px-5 py-4">Tồn kho</th><th className="px-5 py-4">Ngưỡng cảnh báo</th><th className="px-5 py-4">Trạng thái</th><th className="px-5 py-4 text-right">Thao tác</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{ingredients.map((ingredient) => {
                  const low = Number(ingredient.stockQuantity) <= Number(ingredient.lowStockThreshold)
                  return <tr key={ingredient.id} className="hover:bg-orange-50/30">
                    <td className="px-5 py-4"><p className="font-bold">{ingredient.name}</p><p className="text-xs text-slate-400">Đơn vị: {ingredient.unit}</p></td>
                    <td className="px-5 py-4 text-base font-black">{quantity(ingredient.stockQuantity)} <span className="text-xs font-normal text-slate-500">{ingredient.unit}</span></td>
                    <td className="px-5 py-4 text-slate-500">{quantity(ingredient.lowStockThreshold)} {ingredient.unit}</td>
                    <td className="px-5 py-4"><span className={`rounded-full px-3 py-1 text-xs font-bold ${low ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>{low ? 'Sắp hết hàng' : 'Đủ hàng'}</span></td>
                    <td className="px-5 py-4 text-right"><button onClick={() => openEditIngredient(ingredient)} className="mr-3 font-bold text-blue-600">Sửa</button><button onClick={() => openAdjustment(ingredient)} className="font-bold text-orange-600">Nhập / xuất</button></td>
                  </tr>
                })}</tbody>
              </table>
            </div>
          )}
        </section>}

        {activeTab === 'recipes' && <section className="rounded-2xl bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5">
            <h2 className="font-black">Định lượng nguyên liệu theo món</h2>
            <p className="mt-1 text-sm text-slate-500">Nhập lượng dùng cho một phần. Khi thanh toán, hệ thống tự trừ tồn kho theo số phần bán.</p>
          </div>
          <label className="block max-w-xl text-sm font-bold">Chọn món
            <select value={selectedProductId} onChange={(event) => setSelectedProductId(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 font-normal outline-none focus:border-orange-400">
              <option value="">Chọn món cần định lượng</option>
              {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
            </select>
          </label>
          {!ingredients.length && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-700">Hãy thêm nguyên liệu trước khi khai báo định lượng.</p>}
          {selectedProductId && <form onSubmit={saveRecipe} className="mt-5">
            {recipeLoading ? <p className="py-8 text-center text-slate-400">Đang tải định lượng...</p> : recipeLines.length === 0 ? <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Món này chưa có định lượng. Nếu lưu danh sách trống, món sẽ không tự trừ kho.</p> : (
              <div className="space-y-3">
                {recipeLines.map((line, index) => <div key={index} className="grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[1fr_180px_auto]">
                  <select required value={line.ingredientId} onChange={(event) => setRecipeLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ingredientId: event.target.value } : item))} className="min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                    <option value="">Chọn nguyên liệu</option>
                    {ingredients.map((ingredient) => <option key={ingredient.id} value={ingredient.id} disabled={recipeLines.some((item, itemIndex) => itemIndex !== index && item.ingredientId === String(ingredient.id))}>{ingredient.name} ({ingredient.unit})</option>)}
                  </select>
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-500"><input required type="number" min="0.001" step="0.001" value={line.quantity} onChange={(event) => setRecipeLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: event.target.value } : item))} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-900" /> / phần</label>
                  <button type="button" onClick={() => setRecipeLines((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="rounded-lg px-3 py-2 text-sm font-bold text-red-500">Xóa</button>
                </div>)}
              </div>
            )}
            <div className="mt-4 flex flex-wrap justify-between gap-3">
              <button type="button" disabled={!ingredients.length} onClick={() => setRecipeLines((current) => [...current, { ingredientId: '', quantity: '' }])} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-600 disabled:opacity-50">+ Thêm nguyên liệu vào món</button>
              <button disabled={saving || recipeLoading || !ingredients.length} className="rounded-xl bg-orange-500 px-5 py-3 text-sm font-black text-white disabled:opacity-50">{saving ? 'Đang lưu...' : 'Lưu định lượng'}</button>
            </div>
          </form>}
        </section>}

        {activeTab === 'history' && <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
          <div className="border-b px-5 py-4"><h2 className="font-black">Lịch sử nhập / xuất gần đây</h2><p className="mt-1 text-xs text-slate-500">Hiển thị tối đa 100 lần gần nhất. File Excel chứa toàn bộ lịch sử.</p></div>
          {loading ? <p className="p-10 text-center text-slate-400">Đang tải...</p> : movements.length === 0 ? <p className="p-10 text-center text-slate-400">Chưa có giao dịch kho.</p> : <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-400"><tr><th className="px-5 py-4">Thời gian</th><th className="px-5 py-4">Nguyên liệu</th><th className="px-5 py-4">Loại giao dịch</th><th className="px-5 py-4">Số lượng</th><th className="px-5 py-4">Đơn hàng / ghi chú</th><th className="px-5 py-4">Người thực hiện</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{movements.map((movement) => {
                const incoming = movement.movementType === 'IN' || movement.movementType === 'SALE_REVERSAL'
                return <tr key={movement.id}>
                  <td className="whitespace-nowrap px-5 py-4 text-slate-500">{new Date(movement.createdAt).toLocaleString('vi-VN')}</td>
                  <td className="px-5 py-4 font-bold">{movement.ingredient.name}</td>
                  <td className="px-5 py-4">{movementLabel[movement.movementType]}</td>
                  <td className={`px-5 py-4 font-bold ${incoming ? 'text-emerald-600' : 'text-red-500'}`}>{incoming ? '+' : '−'}{quantity(movement.quantity)} {movement.ingredient.unit}</td>
                  <td className="px-5 py-4 text-slate-500">{movement.order ? `Đơn #${movement.order.orderNumber} · ` : ''}{movement.note ?? '—'}</td>
                  <td className="px-5 py-4 text-slate-500">{movement.createdBy?.fullName ?? (movement.order ? 'Thu ngân' : '—')}</td>
                </tr>
              })}</tbody>
            </table>
          </div>}
        </section>}
      </div>

      {ingredientModalOpen && <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/40 p-4">
        <form onSubmit={saveIngredient} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
          <div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-black">{editingIngredient ? 'Sửa nguyên liệu' : 'Thêm nguyên liệu'}</h2><button type="button" onClick={() => setIngredientModalOpen(false)} className="text-2xl text-slate-400">×</button></div>
          <div className="space-y-4">
            <label className="block text-sm font-bold">Tên nguyên liệu<input required maxLength={100} value={ingredientForm.name} onChange={(event) => setIngredientForm((current) => ({ ...current, name: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3 font-normal outline-none focus:border-orange-400" /></label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-bold">Đơn vị tính<input required maxLength={20} placeholder="g, ml, quả..." value={ingredientForm.unit} onChange={(event) => setIngredientForm((current) => ({ ...current, unit: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3 font-normal outline-none focus:border-orange-400" /></label>
              <label className="block text-sm font-bold">Ngưỡng cảnh báo<input required type="number" min="0" step="0.001" value={ingredientForm.low_stock_threshold} onChange={(event) => setIngredientForm((current) => ({ ...current, low_stock_threshold: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3 font-normal outline-none focus:border-orange-400" /></label>
            </div>
          </div>
          <div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setIngredientModalOpen(false)} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-500">Hủy</button><button disabled={saving} className="rounded-xl bg-orange-500 px-5 py-3 text-sm font-black text-white disabled:opacity-50">{saving ? 'Đang lưu...' : 'Lưu nguyên liệu'}</button></div>
        </form>
      </div>}

      {adjustingIngredient && <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/40 p-4">
        <form onSubmit={saveAdjustment} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
          <div className="mb-5 flex items-center justify-between"><div><h2 className="text-xl font-black">Điều chỉnh tồn kho</h2><p className="mt-1 text-sm text-slate-500">{adjustingIngredient.name} · Tồn hiện tại {quantity(adjustingIngredient.stockQuantity)} {adjustingIngredient.unit}</p></div><button type="button" onClick={() => setAdjustingIngredient(null)} className="text-2xl text-slate-400">×</button></div>
          <div className="space-y-4">
            <label className="block text-sm font-bold">Loại giao dịch<select value={adjustmentType} onChange={(event) => setAdjustmentType(event.target.value as 'IN' | 'OUT')} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-3"><option value="IN">Nhập kho</option><option value="OUT">Xuất kho</option></select></label>
            <label className="block text-sm font-bold">Số lượng<input required type="number" min="0.001" step="0.001" value={adjustmentQuantity} onChange={(event) => setAdjustmentQuantity(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3 font-normal" /></label>
            <label className="block text-sm font-bold">Ghi chú <span className="font-normal text-slate-400">(không bắt buộc)</span><input maxLength={255} value={adjustmentNote} onChange={(event) => setAdjustmentNote(event.target.value)} placeholder="Ví dụ: Nhập hàng từ nhà cung cấp" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3 font-normal" /></label>
          </div>
          <div className="mt-6 flex justify-end gap-3"><button type="button" onClick={() => setAdjustingIngredient(null)} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-500">Hủy</button><button disabled={saving} className="rounded-xl bg-orange-500 px-5 py-3 text-sm font-black text-white disabled:opacity-50">{saving ? 'Đang lưu...' : 'Lưu giao dịch'}</button></div>
        </form>
      </div>}
    </main>
  )
}
