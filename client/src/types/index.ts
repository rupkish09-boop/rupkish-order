export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface CompanyPurchasedItem {
  mySku: string;
  companySku: string;
  productName: string;
  totalQuantity: number;
  totalSpend: number;
  lastRate: number;
  lastPurchaseDate: string;
  availableStock: number;
}

export interface Company {
  _id: string;
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  gstNumber?: string;
  notes?: string;
  isActive: boolean;
  totalProducts?: number;
  totalPurchases?: number;
  totalStockPurchased?: number;
  draftStockUnits?: number;
  totalPurchaseAmount?: number;
  totalPaidAmount?: number;
  totalPendingAmount?: number;
  purchasedItems?: CompanyPurchasedItem[];
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  _id: string;
  mySku: string;
  companyName: string;
  companySku: string;
  purchaseRate: number;
  igstPercent: number;
  sgstPercent: number;
  finalPurchaseAmount: number;
  sellingPrice: number;
  productName?: string;
  category?: string;
  lowStockThreshold: number;
  createdAt: string;
  updatedAt: string;
  availableStock?: number;
  reservedStock?: number;
}

export interface PurchaseItem {
  productId: string;
  mySku: string;
  companySku: string;
  purchaseRate: number;
  igstPercent: number;
  sgstPercent: number;
  unitFinalAmount: number;
  quantity: number;
  lineTotal: number;
}

export interface Purchase {
  _id: string;
  purchaseId: string;
  purchaseDate: string;
  companyName: string;
  paymentStatus: 'Pending' | 'Paid' | 'Partial';
  paymentType?: 'GPay' | 'PhonePay' | 'cheque' | 'RTGS' | 'CASH' | '';
  paidAmount: number;
  totalPurchaseAmount: number;
  status: 'Received' | 'Draft';
  notes?: string;
  items: PurchaseItem[];
  createdAt: string;
  updatedAt: string;
}

export interface Order {
  _id: string;
  orderId: string;
  orderDate: string;
  productId: string;
  mySku: string;
  masterSku: string;
  companyName: string;
  companySku: string;
  size: string;
  quantity: number;
  purchaseRate: number;
  sellingPrice: number;
  commission: number;
  shippingCharge: number;
  fixedFee: number;
  revenue: number;
  totalCharges: number;
  profitBeforePurchaseCost: number;
  purchaseCost: number;
  netProfit: number;
  orderStatus: 'Confirm' | 'Return' | 'Cancelled';
  fulfillmentStatus: 'Reserved' | 'Dispatched' | 'Delivered' | 'Returned' | 'Cancelled';
  stockShortage: number;
  stockReservedOrDeducted: number;
  returnId?: string | null;
  returnDate?: string | null;
  returnStatus?: 'RTO' | 'Customer' | null;
  returnedQuantity: number;
  damagedReturnedQuantity: number;
  realizedRevenue: number;
  realizedCommission: number;
  realizedShippingCharge: number;
  realizedFixedFee: number;
  realizedReturnPenalty: number;
  realizedPurchaseCost: number;
  realizedNetProfit: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReturnRecord {
  _id: string;
  returnId: string;
  orderObjectId: string;
  orderId: string;
  productId: string;
  mySku: string;
  companyName: string;
  companySku: string;
  returnDate: string;
  returnType: 'Customer' | 'RTO';
  isWrongReturn?: boolean;
  returnReason?: string;
  returnedQuantity: number;
  receiptStatus: 'PendingReceipt' | 'RestoredToAvailable' | 'MovedToDamaged';
  condition: 'Good' | 'Damaged' | null;
  stockProcessed: boolean;
  stockProcessedAt?: string | null;
  refundedCommission: number;
  refundedShippingCharge: number;
  refundedFixedFee: number;
  returnPenaltyCharge: number;
  orderPurchaseRate?: number;
  orderRealizedNetProfit?: number;
  notes?: string;
  createdAt: string;
}

export interface InventoryItem {
  _id: string;
  productId: string;
  mySku: string;
  companyName: string;
  companySku: string;
  productName: string;
  category: string;
  purchaseRate: number;
  sellingPrice: number;
  lowStockThreshold: number;
  availableStock: number;
  reservedStock: number;
  soldQuantity: number;
  returnedQuantity: number;
  damagedQuantity: number;
  inventoryValue: number;
  stockStatus: 'In Stock' | 'Low Stock' | 'Out of Stock';
  lastUpdatedAt: string;
}

export interface StockMovement {
  _id: string;
  mySku: string;
  companyName: string;
  movementType: string;
  quantityDelta: number;
  bucket: string;
  previousBalance: number;
  newBalance: number;
  referenceType: string;
  referenceId: string;
  reason?: string;
  notes?: string;
  movementDate: string;
  createdAt: string;
}

export interface SupplierExchange {
  _id: string;
  exchangeId: string;
  exchangeDate: string;
  companyName: string;
  returnedMySku: string;
  returnedRate: number;
  receivedMySku: string;
  receivedRate: number;
  quantity: number;
  priceDifference: number;
  paymentStatus: 'Paid' | 'Pending' | 'Settled';
  paymentType?: string;
  notes?: string;
}

export interface AppSettings {
  businessName: string;
  currencySymbol: string;
  allowInsufficientStockOrders: boolean;
  defaultLowStockThreshold: number;
  autoMarkOrderDelivered: boolean;
  transactionsSupported?: boolean;
}
