import type { HubriseOrderInfo, HubriseProductFields } from '~/utils/hubrise'
// Types/index.ts
export interface Translation {
  language: string
  name: string
  description: string | null
}

export interface ChoiceTranslation {
  locale: string
  name: string
}

export interface ProductChoice {
  id: string
  productId: string
  choiceGroupId?: string
  priceModifier: string
  sortOrder: number
  name: string
  translations: ChoiceTranslation[]
  /** False while the option is sold out (POS or sold-out toggle); absent on an older server. */
  isAvailable?: boolean
}

export interface ProductChoiceGroup {
  id: string
  productId: string
  minSelections: number
  maxSelections: number
  sortOrder: number
  name: string
  translations: ChoiceTranslation[]
  choices: ProductChoice[]
}

export interface ChoiceTranslationInput {
  locale: string
  name: string
}

export interface CreateProductChoiceInput {
  productId: string
  priceModifier: string
  sortOrder: number
  translations: ChoiceTranslationInput[]
}

export interface UpdateProductChoiceInput {
  isAvailable?: boolean
  priceModifier?: string
  sortOrder?: number
  translations?: ChoiceTranslationInput[]
}

export type VatCategory = 'food' | 'beverage' | 'zero_rated' | 'out_of_scope'

/** The catalog sync fields of a product (admin only); absent on an older server. */
export interface ProductCatalogFields {
  /** The POS key: `pos-i...` from the POS, `d-...` made here; null while it waits for a manual link. */
  posKey?: string | null
  /** `product`, or `charge` for a POS fee (never sold on the webshop). */
  kind?: string
  /** False once retired (on the POS or here): hidden and unavailable on the webshop. */
  active?: boolean
  onPos?: boolean
  sortOrder?: number
  /** The VAT letters (A 21, B 12, C 6, D 0, X out of scope) eaten in and taken away or delivered. */
  vatEatIn?: string
  vatTakeaway?: string
  /** The rates of the letters, as text ("12", "6"). */
  vatEatInRate?: string
  vatTakeawayRate?: string
  /** The letters were guessed by the migration: the owner checks and saves them. */
  vatReviewNeeded?: boolean
}

export interface Product extends HubriseProductFields, ProductCatalogFields {
  categoryId: string
  code: string | null
  id: string
  isAvailable: boolean
  isDiscountable: boolean
  /** In the row at the top of the webshop's menu. */
  isFeatured: boolean
  /** The product's own price on a pickup order (replaces the pickup discount), null if none. */
  takeawayPrice: string | null
  /** When the image was last stored, null if never. Versions the image URL. */
  imageUpdatedAt?: string | null
  isHalal: boolean
  isLunchOnly: boolean
  isSpicy: boolean
  isVegetarian: boolean
  isVisible: boolean
  pieceCount: number | null
  price: string
  slug: string
  vatCategory: VatCategory

  name: string
  description: string | null

  category: ProductCategory
  choices: ProductChoice[]
  choiceGroups?: ProductChoiceGroup[]

  translations: Translation[]
}

export interface ProductCategory {
  id: string
  name: string
  order: number
  slug: string

  translations: Translation[]
}

export interface CreateProductInput {
  categoryId: string
  code?: string
  isAvailable: boolean
  isDiscountable: boolean
  /** In the row at the top of the webshop's menu. */
  isFeatured: boolean
  /** Empty: no own price on a pickup order. */
  takeawayPrice?: string
  isHalal: boolean
  isLunchOnly: boolean
  isSpicy: boolean
  isVegetarian: boolean
  isVisible: boolean
  pieceCount?: number
  price: string
  /** The legacy VAT category; a server with the VAT letters takes vatEatIn and vatTakeaway instead. */
  vatCategory?: VatCategory
  vatEatIn?: string
  vatTakeaway?: string
  onPos?: boolean
  sortOrder?: number

  translations: TranslationInput[]

  image?: File
  removeBackground?: boolean
}

export interface UpdateProductInput {
  categoryID?: string
  code?: string | null
  isAvailable?: boolean
  isDiscountable?: boolean
  isFeatured?: boolean
  /** Empty removes it. */
  takeawayPrice?: string
  isHalal?: boolean
  isLunchOnly?: boolean
  isSpicy?: boolean
  isVegetarian?: boolean
  isVisible?: boolean
  pieceCount?: number | null
  price?: string
  vatCategory?: VatCategory
  vatEatIn?: string
  vatTakeaway?: string
  onPos?: boolean
  sortOrder?: number

  translations?: TranslationInput[]

  image?: File
  removeBackground?: boolean
}

export interface UpdateProductRequest {
  id: string
  input: UpdateProductInput
}

export interface TranslationInput {
  description?: string
  language: string
  name: string
}

export type CouponStatus = 'ACTIVE' | 'INACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'EXHAUSTED'

export interface Coupon {
  id: string
  code: string
  discountType: string
  discountValue: string
  minOrderAmount: string | null
  maxUses: number | null
  maxUsesPerUser: number | null
  usedCount: number
  isActive: boolean
  /** Only the iOS/Android app can redeem it: the website refuses it. */
  appOnly: boolean
  status: CouponStatus
  validFrom: string | null
  validUntil: string | null
  createdAt: string
}

export interface CreateCouponInput {
  /** Without one the server makes a unique code. */
  code?: string | null
  discountType: string
  discountValue: string
  minOrderAmount?: string | null
  maxUses?: number | null
  maxUsesPerUser?: number | null
  isActive: boolean
  appOnly?: boolean
  validFrom?: string | null
  validUntil?: string | null
}

export interface UpdateCouponInput {
  code?: string
  discountType?: string
  discountValue?: string
  minOrderAmount?: string | null
  maxUses?: number | null
  maxUsesPerUser?: number | null
  isActive?: boolean
  appOnly?: boolean
  validFrom?: string | null
  validUntil?: string | null
}

export interface User {
  email: string
  firstName: string
  id: string
  isAdmin: boolean
  lastName: string
  phoneNumber: string | null

  address: Address | null
}

export interface Customer {
  id: string
  firstName: string
  lastName: string
  phoneNumber: string | null
}

export type OrderStatus = OrderDeliveryStatus | OrderPickUpStatus

export type OrderDeliveryStatus =
  | 'PENDING'
  | 'PREPARING'
  | 'AWAITING_PICK_UP'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'FAILED'
export type OrderPickUpStatus =
  | 'PENDING'
  | 'PREPARING'
  | 'AWAITING_PICK_UP'
  | 'PICKED_UP'
  | 'CANCELLED'
  | 'FAILED'
export type OrderType = 'DELIVERY' | 'PICKUP'
export interface Order {
  /** The HubRise side of the order; null when it never reached HubRise, absent where the server has none. */
  hubrise?: HubriseOrderInfo | null
  addressExtra: string | null
  addressId: string | null
  createdAt: string
  deliveryFee: string | null
  /** Fee of an online payment, null or zero for cash. */
  transactionFee?: string | null
  /** Cash order: the note the customer pays with, so the courier brings change. */
  cashPaymentAmount?: string | null
  couponCode: string | null
  discountAmount: string
  preferredReadyTime: string | null
  estimatedReadyTime: string | null
  id: string
  isOnlinePayment: boolean
  orderExtra: { name: string | null; options: string[] | null }[] | null
  orderNote: string | null
  paymentID: string | null
  status: OrderStatus
  totalPrice: string
  type: OrderType
  updatedAt: string
  userId: string

  isManualAddress: boolean

  // Computed helper fields
  displayCustomerName: string
  displayAddress: string

  address: Address | null
  customer: Customer | null
  items: OrderProduct[]
  payment: OrderPayment | null
}

export interface OrderProduct {
  quantity: number
  totalPrice: string
  unitPrice: string

  product: Product
  /** First chosen option, for the orders from before the option groups. */
  choice: ProductChoice | null
  /** Every chosen option. */
  selections?: { quantity: number; choice: Pick<ProductChoice, 'id' | 'name'> }[]
}

/** What the board knows of a payment: a Mollie one, or cash that staff collected. */
export type OrderPayment = Partial<MolliePayment> & { status: string }

export const CANCELLATION_REASONS = [
  'OUT_OF_STOCK',
  'KITCHEN_CLOSED',
  'DELIVERY_AREA',
  'DELAY_TOO_LONG',
  'DUPLICATE',
  'CUSTOMER_REQUEST',
  'OTHER',
] as const
export type CancellationReason = (typeof CANCELLATION_REASONS)[number]

/**
 * What staff can choose. An installed customer app older than these two reasons shows their raw code: offer them (use
 * CANCELLATION_REASONS and delete this) once the app that knows them is in the stores.
 */
export const OFFERED_REASONS = CANCELLATION_REASONS.filter(
  (reason) => reason !== 'DELAY_TOO_LONG' && reason !== 'CUSTOMER_REQUEST',
)

export interface MolliePayment {
  createdAt: string
  id: string
  links: object
  orderId: string
  paidAt: string | null
  status: string
  /** In euros; null for cash. */
  amount?: number | null
  amountRefunded?: number | null
}

export interface Address {
  id: string
  streetName: string
  houseNumber: string
  boxNumber: string | null
  municipalityName: string
  postcode: string
  distance: number
}

// --- Customer Statistics Types ---

export interface CustomerStats {
  userId: string
  firstName: string
  lastName: string
  email: string
  phoneNumber: string | null
  registeredAt: string
  totalOrders: number
  totalAmount: string
  averageOrderAmount: string
  firstOrderDate: string
  lastOrderDate: string
  preferredOrderType: OrderType
  deliveryCount: number
  pickupCount: number
}

export interface CustomerStatsSummary {
  totalCustomers: number
  totalRevenue: string
  averageOrderValue: string
  totalOrders: number
}

export interface CustomerStatsResponse {
  summary: CustomerStatsSummary
  customers: CustomerStats[]
}

export interface CustomerStatsInput {
  startDate?: string
  endDate?: string
  orderType?: OrderType
  minOrders?: number
}
