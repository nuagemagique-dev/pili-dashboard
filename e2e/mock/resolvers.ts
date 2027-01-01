import { GraphQLFailure, type Operations, type RequestContext } from './graphql.ts'
import { type Json, type MockState, productOf } from './state.ts'

/*
 * One resolver per root query / mutation / subscription the dashboard uses. Input is validated only as far as the
 * dashboard relies on it (an order moves along the allowed statuses, a product keeps what the input does not touch).
 */

/** Same table as `getAllowedStatuses` in utils/orders.ts, kept apart on purpose: the mock is the server's opinion. */
function allowedNext(status: string, type: string): string[] {
  switch (status) {
    case 'PENDING':
      return ['PREPARING', 'CANCELLED']
    case 'PREPARING':
      return ['AWAITING_PICK_UP', 'CANCELLED']
    case 'AWAITING_PICK_UP':
      return type === 'DELIVERY'
        ? ['OUT_FOR_DELIVERY', 'CANCELLED']
        : ['PICKED_UP', 'FAILED', 'CANCELLED']
    case 'OUT_FOR_DELIVERY':
      return ['DELIVERED', 'FAILED', 'CANCELLED']
    default:
      return []
  }
}

const record = (value: unknown): Json =>
  value !== null && typeof value === 'object' ? (value as Json) : {}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

function requireOrder({ state }: RequestContext, id: unknown): Json {
  const order = state.orders.get(text(id))
  if (!order) throw new GraphQLFailure('NOT_FOUND', 'order not found')
  return order
}

function requireProduct({ state }: RequestContext, id: unknown): Json {
  const product = state.products.get(text(id))
  if (!product) throw new GraphQLFailure('NOT_FOUND', 'product not found')
  return product
}

/** The dashboard sends `categoryID` (sic) on update and `categoryId` on create. */
function productFields(input: Json): Json {
  const { categoryID, categoryId, translations, ...rest } = input
  // The upload fields are not product fields.
  const fields: Json = { ...rest }
  delete fields.image
  delete fields.removeBackground
  const category = text(categoryID ?? categoryId)
  if (category !== '') fields.categoryId = category
  if (Array.isArray(translations)) {
    fields.translations = translations.map((tr) => ({
      language: text(record(tr).language),
      name: text(record(tr).name),
      description: record(tr).description ?? null,
    }))
    const fr = (fields.translations as Json[]).find((tr) => tr.language === 'fr')
    if (fr) fields.name = fr.name
  }
  return fields
}

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const OPEN = { open: '11:30', close: '14:00', dinnerOpen: '17:30', dinnerClose: '22:00' }

const restaurantConfigOf = (state: MockState): Json => ({
  orderingEnabled: state.orderingEnabled,
  deliveryEnabled: state.deliveryEnabled,
  deliveryOffered: true,
  openingHours: Object.fromEntries(DAYS.map((day) => [day, OPEN])),
  orderingHours: null,
  preparationMinutes: 30,
})

export const operations: Operations = {
  queries: {
    me: ({ state }) => ({
      id: 'user-admin',
      email: 'staff@example.test',
      firstName: 'Eva',
      lastName: 'Staff',
      phoneNumber: null,
      isAdmin: !state.scenario.nonAdmin,
      address: null,
    }),
    orders: ({ state }) =>
      [...state.orders.values()].toSorted((a, b) =>
        text(b.createdAt).localeCompare(text(a.createdAt)),
      ),
    order: (context, args) => requireOrder(context, args.id),
    products: ({ state }) => [...state.products.values()],
    productCategories: ({ state }) => [
      ...new Map(
        [...state.products.values()].map((p) => [text(record(p.category).id), p.category]),
      ).values(),
    ],
    coupons: ({ state }) => [...state.coupons.values()],
    restaurantConfig: ({ state }) => restaurantConfigOf(state),
    assistantConnection: () => ({
      enabled: false,
      state: 'UNAVAILABLE',
      botUsername: null,
      accounts: [],
      maxAccounts: 3,
      problemSince: null,
    }),
    // A server without HubRise configured: what toHubriseStatus returns in pili-api.
    scheduleOverrides: () => [],
    advanceOrderDates: () => [],
    hubriseStatus: () => ({
      available: false,
      connected: false,
      enabled: false,
      accountId: null,
      accountName: null,
      locationId: null,
      locationName: null,
      catalogId: null,
      catalogName: null,
      customerListId: null,
      customerListName: null,
      features: {
        pushOrders: false,
        syncStatus: false,
        syncInventory: false,
        syncCatalog: false,
        publishCatalog: false,
        relayOrders: false,
      },
      syncCustomers: false,
      catalogAutoImport: false,
      catalogUpdateAvailable: false,
      catalogPendingReview: false,
      autoRefundOnCancel: false,
      catalogLanguage: 'fr',
      variantRef: null,
      channelName: null,
      deliveryChargeRef: null,
      paymentFeeChargeRef: null,
      platformPrices: [],
      importImages: false,
      lastCatalogSyncAt: null,
      lastEventAt: null,
      authErrorAt: null,
      lastError: null,
      relinkRequired: false,
      backlog: { pending: 0, parked: 0 },
      unlinkedProducts: 0,
      attention: 0,
      relayCashRefs: ['CASH'],
      relayCardRefs: [],
      relayOwnDeliveryRefs: [],
      relayAttention: 0,
      openingHours: {
        enabled: false,
        active: false,
        pending: false,
        lastSentAt: null,
        lastCheckedAt: null,
        lastError: null,
        lastErrorAt: null,
        warnings: [],
        pausedAt: null,
        pauseResumeAt: null,
      },
      catalogDirection: 'NONE',
      publish: {
        enabled: false,
        active: false,
        pending: false,
        pendingSince: null,
        nextPublishAt: null,
        publishing: false,
        lastPublishedAt: null,
        firstPublishConfirmedAt: null,
        awaitingFirstPublish: false,
        lastError: null,
        lastErrorCode: null,
        lastErrorAt: null,
        externalChangeAt: null,
        needsReconnectForWrite: false,
        accountCatalogDetected: false,
        publishImages: false,
        publishedProducts: 0,
        pendingProducts: 0,
        mergedCatalog: false,
        heldReason: null,
        queuedRequests: 0,
        lastRequest: null,
      },
    }),
  },

  mutations: {
    updateOrder: (context, args) => {
      const { state } = context
      const order = requireOrder(context, args.id)
      const input = record(args.input)
      const target = text(input.status)
      if (target !== '' && target !== order.status) {
        if (!allowedNext(text(order.status), text(order.type)).includes(target)) {
          throw new GraphQLFailure(
            'INVALID_STATUS_TRANSITION',
            `cannot go from ${text(order.status)} to ${target}`,
          )
        }
        order.status = target
      }
      if (typeof input.estimatedReadyTime === 'string') {
        order.estimatedReadyTime = input.estimatedReadyTime
      }
      order.updatedAt = new Date().toISOString()
      state.publish('orderUpdated', order)
      return order
    },
    updatePaymentStatus: (context, args) => {
      const { state } = context
      const order = requireOrder(context, args.orderId)
      order.payment = { ...record(order.payment), status: text(args.status) }
      order.updatedAt = new Date().toISOString()
      state.publish('orderUpdated', order)
      return { id: order.id, status: text(args.status) }
    },
    refundOrder: (context, args) => {
      const { state } = context
      const order = requireOrder(context, args.id)
      if (order.status !== 'FAILED') {
        throw new GraphQLFailure('USER_ERROR', 'only a failed order can be refunded')
      }
      const payment = record(order.payment)
      order.payment = { ...payment, amountRefunded: payment.amount }
      order.updatedAt = new Date().toISOString()
      state.publish('orderUpdated', order)
      return order
    },
    updateOrderingEnabled: ({ state }, args) => {
      state.orderingEnabled = args.enabled === true
      state.publish('restaurantConfigUpdated', restaurantConfigOf(state))
      return { orderingEnabled: state.orderingEnabled }
    },
    updateDeliveryEnabled: ({ state }, args) => {
      state.deliveryEnabled = args.enabled === true
      state.publish('restaurantConfigUpdated', restaurantConfigOf(state))
      return { deliveryEnabled: state.deliveryEnabled }
    },
    createProduct: ({ state }, args) => {
      const id = state.nextId('prod-new')
      const product = {
        ...productOf({ id, name: 'Nouveau', price: '0', code: null, categoryId: 'cat-sushi' }),
        ...productFields(record(args.input)),
      }
      const category = [...state.products.values()]
        .map((p) => record(p.category))
        .find((c) => c.id === product.categoryId)
      if (category) product.category = category
      state.products.set(id, product)
      state.publish('productUpdated', product)
      return product
    },
    updateProduct: (context, args) => {
      const { state } = context
      const product = requireProduct(context, args.id)
      Object.assign(product, productFields(record(args.input)))
      state.publish('productUpdated', product)
      return product
    },
    createCoupon: ({ state }, args) => {
      const input = record(args.input)
      const code = text(input.code).toUpperCase() || state.nextId('AUTO')
      if ([...state.coupons.values()].some((c) => c.code === code)) {
        throw new GraphQLFailure('COUPON_CODE_TAKEN', 'code already used')
      }
      const id = state.nextId('coupon-new')
      const coupon: Json = {
        usedCount: 0,
        maxUses: null,
        maxUsesPerUser: null,
        minOrderAmount: null,
        validFrom: null,
        validUntil: null,
        appOnly: false,
        ...input,
        id,
        code,
        status: input.isActive === false ? 'INACTIVE' : 'ACTIVE',
        createdAt: new Date().toISOString(),
      }
      state.coupons.set(id, coupon)
      state.publish('couponUpdated', coupon)
      return coupon
    },
    deleteCoupon: ({ state }, args) => {
      state.coupons.delete(text(args.id))
      return true
    },
    updateCoupon: (context, args) => {
      const { state } = context
      const coupon = state.coupons.get(text(args.id))
      if (!coupon) throw new GraphQLFailure('NOT_FOUND', 'coupon not found')
      Object.assign(coupon, record(args.input))
      coupon.status = coupon.isActive === false ? 'INACTIVE' : 'ACTIVE'
      state.publish('couponUpdated', coupon)
      return coupon
    },
  },

  // The topic of an event is the name of the subscription field.
  subscriptions: {
    orderUpdated: { payload: (event) => event },
    orderCreated: { payload: (event) => event },
    restaurantConfigUpdated: { payload: (event) => event },
    scheduleOverridesUpdated: { payload: (event) => event },
    productUpdated: { payload: (event) => event },
    couponUpdated: { payload: (event) => event },
    assistantConnectionUpdated: { payload: (event) => event },
  },
}
