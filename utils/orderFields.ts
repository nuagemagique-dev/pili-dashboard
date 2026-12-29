import { HUBRISE_ORDER_FIELDS } from '~/utils/hubrise'

/**
 * What the orders board and the order page read of an order: the same for the list, a new order and a single order, so
 * an order looks the same wherever it came from. A caller goes through orderDocument for a server without HubRise.
 */
export const ORDER_FIELDS = `
  id
  createdAt
  updatedAt
  status
  type
  isOnlinePayment
  couponCode
  discountAmount
  deliveryFee
  transactionFee
  cashPaymentAmount
  totalPrice
  preferredReadyTime
  estimatedReadyTime
  addressExtra
  orderNote
  orderExtra
  isManualAddress
  displayCustomerName
  displayAddress
  address {
    id
    streetName
    houseNumber
    boxNumber
    municipalityName
    postcode
    distance
  }
  customer {
    id
    firstName
    lastName
    phoneNumber
  }
  payment {
    status
  }
  items {
    unitPrice
    quantity
    totalPrice
    product {
      id
      code
      name
      translations {
        language
        name
      }
      category {
        id
        name
        translations {
          language
          name
        }
      }
    }
    choice {
      id
      name
    }
    selections {
      quantity
      choice {
        id
        name
      }
    }
  }
  ${HUBRISE_ORDER_FIELDS}
`
