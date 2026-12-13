import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Minus, Plus, Trash2, ArrowLeft, ShoppingCart, ArrowRight, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCart } from '@/context/CartContext';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/format';
import { EmptyState } from '@/components/Common';
import { calculateDeliveryFee } from '@/lib/deliveryPricing';
import {
  calculateCheckoutCharges,
  getCheckoutFeesConfig,
  fetchCheckoutFeesConfigFromServer,
  CHECKOUT_FEES_EVENT,
  type CheckoutFeesConfig,
} from '@/lib/checkoutFees';

export function CartPage() {
  const { t } = useTranslation();
  const { items, updateQuantity, removeFromCart, itemsTotal, clearCart } = useCart();
  const { selectedStore } = useStore();
  const navigate = useNavigate();
  const [feesConfig, setFeesConfig] = useState<CheckoutFeesConfig>(() => getCheckoutFeesConfig());

  useEffect(() => {
    let active = true;
    fetchCheckoutFeesConfigFromServer().then((cfg) => {
      if (active) setFeesConfig(cfg);
    });
    const onFeesUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ config?: CheckoutFeesConfig }>).detail;
      if (detail?.config) {
        setFeesConfig(detail.config);
      } else {
        setFeesConfig(getCheckoutFeesConfig());
      }
    };
    window.addEventListener(CHECKOUT_FEES_EVENT, onFeesUpdated);
    return () => {
      active = false;
      window.removeEventListener(CHECKOUT_FEES_EVENT, onFeesUpdated);
    };
  }, []);

  const deliveryBreakdown = useMemo(() => {
    return calculateDeliveryFee(items, selectedStore);
  }, [items, selectedStore]);

  const charges = useMemo(() => {
    return calculateCheckoutCharges({
      itemsTotal,
      storeDeliveryFee: deliveryBreakdown.totalDeliveryFee,
      storeDeliveryLabel: deliveryBreakdown.appliedRuleLabel,
      storeAmountNeededForFreeDelivery: deliveryBreakdown.amountNeededForFreeDelivery,
      config: feesConfig,
    });
  }, [itemsTotal, deliveryBreakdown, feesConfig]);

  const deliveryCharge = charges.deliveryFee;
  const grandTotal = charges.grandTotal;

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-md px-4 py-6">
        <EmptyState
          icon={ShoppingCart}
          title={t('cartPage.emptyTitle', 'Your cart is empty')}
          subtitle={t('cartPage.emptySubtitle', 'Add some fresh groceries or reorder from your previous purchases')}
          action={
            <div className="flex flex-col gap-2.5 w-full max-w-xs mx-auto">
              <button onClick={() => navigate('/products')} className="btn-primary">
                <ShoppingCart className="h-4 w-4" /> {t('cartPage.browseProducts', 'Browse Products')}
              </button>
              <button
                onClick={() => navigate('/track')}
                className="btn-secondary text-xs flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5 text-emerald-600" /> {t('cartPage.trackOrReorder', 'Track or Reorder with Order ID')}
              </button>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-6">
      <button
        onClick={() => navigate(-1)}
        className="mb-4 flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-gray-700"
      >
        <ArrowLeft className="h-4 w-4" /> {t('cartPage.continueShopping', 'Continue Shopping')}
      </button>

      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-extrabold text-gray-900">
          {items.length === 1
            ? t('cartPage.singleItem', 'Cart (1 item)')
            : t('cartPage.itemsCount', { count: items.length, defaultValue: `Cart (${items.length} items)` })}
        </h1>
        <button
          onClick={clearCart}
          className="text-sm font-medium text-rose-500 transition-colors hover:text-rose-600"
        >
          {t('cartPage.clearAll', 'Clear all')}
        </button>
      </div>

      <div className="space-y-4">
        {/* Cart items */}
        <div className="space-y-3">
          {items.map((item) => (
            <div
              key={item.product.id}
              className="card flex items-center gap-3 p-3 animate-fade-in"
            >
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-gray-50">
                {item.product.image_url ? (
                  <img
                    src={item.product.image_url}
                    alt={item.product.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-2xl font-bold text-gray-200">
                    {item.product.name[0]}
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-bold text-gray-900 truncate">
                  {item.product.name}
                </h3>
                <p className="text-xs text-gray-400">{item.product.unit}</p>
                <p className="mt-1 text-sm font-bold text-emerald-600">
                  {formatCurrency(item.product.price)}
                </p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <button
                  onClick={() => removeFromCart(item.product.id)}
                  className="text-gray-300 transition-colors hover:text-rose-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      updateQuantity(item.product.id, item.quantity - 1)
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-gray-200 text-gray-600 transition-colors hover:bg-gray-50"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-8 text-center text-sm font-bold text-gray-900">
                    {item.quantity}
                  </span>
                  <button
                    onClick={() =>
                      updateQuantity(item.product.id, item.quantity + 1)
                    }
                    disabled={item.quantity >= item.product.stock}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-gray-200 text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Summary */}
        <div>
          <div className="card sticky top-20 p-4">
            <h2 className="font-bold text-gray-900 mb-3">{t('cartPage.orderSummary', 'Order Summary')}</h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">{t('cartPage.itemsTotal', 'Items total')}</span>
                <span className="font-semibold text-gray-900">
                  {formatCurrency(itemsTotal)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500 flex items-center gap-1.5 flex-wrap">
                  <span>{t('cartPage.deliveryCharge', 'Delivery charge')}</span>
                  {charges.deliveryLabel && (
                    <span className="text-[10px] bg-emerald-50 text-emerald-800 px-1.5 py-0.5 rounded font-medium border border-emerald-200">
                      {charges.deliveryLabel}
                    </span>
                  )}
                </span>
                <span className="font-semibold text-gray-900">
                  {deliveryCharge === 0 ? (
                    <span className="text-emerald-600 font-bold">{t('cartPage.free', 'FREE')}</span>
                  ) : (
                    formatCurrency(deliveryCharge)
                  )}
                </span>
              </div>
              {charges.isDeliveryIncluded && deliveryCharge > 0 && charges.amountNeededForFreeDelivery > 0 && (
                <p className="text-xs text-amber-800 bg-amber-50/80 p-2 rounded-lg border border-amber-200 font-medium">
                  {t('cartPage.freeDeliveryPromo', {
                    amount: charges.amountNeededForFreeDelivery,
                    defaultValue: `Add ${formatCurrency(charges.amountNeededForFreeDelivery)} more for FREE delivery!`
                  })}
                </p>
              )}
              {charges.isConvenienceIncluded && (
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">{charges.convenienceLabel}</span>
                  <span className="font-semibold text-gray-900">
                    {charges.convenienceWaived || charges.convenienceFee === 0 ? (
                      <span className="text-emerald-600 font-bold">
                        {charges.convenienceWaived ? 'FREE (Waived)' : 'FREE'}
                      </span>
                    ) : (
                      formatCurrency(charges.convenienceFee)
                    )}
                  </span>
                </div>
              )}
              {charges.isPaymentPlatformIncluded && charges.paymentPlatformFee > 0 && (
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">{charges.paymentPlatformLabel}</span>
                  <span className="font-semibold text-gray-900">
                    {formatCurrency(charges.paymentPlatformFee)}
                  </span>
                </div>
              )}
              <div className="border-t border-gray-100 pt-2 flex justify-between">
                <span className="font-bold text-gray-900">{t('cartPage.total', 'Total')}</span>
                <span className="text-lg font-extrabold text-emerald-600">
                  {formatCurrency(grandTotal)}
                </span>
              </div>
            </div>



            <button
              onClick={() => navigate('/checkout')}
              className="btn-primary w-full mt-4"
            >
              {t('cartPage.proceedToCheckout', 'Proceed to Checkout')} <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
