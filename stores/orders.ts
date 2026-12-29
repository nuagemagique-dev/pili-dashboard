import type { Order } from '@/types'
import { defineStore } from 'pinia'

export const useOrdersStore = defineStore('orders', {
  state: () => ({
    orders: [] as Order[],
    acknowledgedOrderIds: new Set<string>(),
  }),
  getters: {
    /** New orders nobody has looked at yet, the one that has waited longest first. */
    unacknowledgedPending(state): Order[] {
      return state.orders
        .filter((o) => o.status === 'PENDING' && !state.acknowledgedOrderIds.has(o.id))
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    },
    unacknowledgedPendingCount(): number {
      return this.unacknowledgedPending.length
    },
    /** Orders waiting to be accepted: the chime rings until there is none. */
    pendingCount(state): number {
      return state.orders.filter((o) => o.status === 'PENDING').length
    },
  },
  actions: {
    setOrders(orders: Order[]) {
      this.orders = orders
      // Only an order still waiting for an answer is news to whoever opens the board.
      orders.forEach((o) => {
        if (o.status !== 'PENDING') this.acknowledgedOrderIds.add(o.id)
      })
    },
    updateOrder(order: Partial<Order>) {
      const index = this.orders.findIndex((o) => o.id === order.id)
      if (index !== -1) {
        this.orders[index] = { ...this.orders[index]!, ...order } as Order
      }
    },
    addOrder(order: Order) {
      // Prepend to array, NOT acknowledged (new from subscription)
      this.orders.unshift(order)
    },
    acknowledgeOrder(orderId: string) {
      this.acknowledgedOrderIds.add(orderId)
    },
  },
})
