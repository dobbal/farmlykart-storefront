import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  region: string;
  badge?: string;
  description: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  {
    code: 'te',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    region: 'ఆంధ్రప్రదేశ్ & తెలంగాణ',
    badge: 'ప్రాంతీయ భాష',
    description: 'రైతు సంఘాలు & సహకార విక్రయాలు',
  },
  {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    region: 'All Regions',
    badge: 'Standard',
    description: 'Direct Farm-to-Home Marketplace',
  },
];

const resources = {
  en: {
    translation: {
      nav: {
        home: 'Home',
        categories: 'Categories',
        saved: 'Saved',
        cart: 'Cart',
        track: 'Track Order',
        search: 'Search',
        changeStore: 'Change',
        activeStore: 'Active Store',
        language: 'Language',
        selectLanguage: 'Select Language',
      },
      hero: {
        badge: 'Direct Farm-to-Doorstep',
        title: 'Select Your Cooperative Store',
        description: 'Choose an available local farming society or farmer cooperative to view their fresh local produce and begin shopping.',
        availableCount: 'Available Stores',
        directDelivery: 'Direct Delivery',
        directDeliveryDesc: 'Fresh from farm',
        residueFree: '100% Residue-Free',
        residueFreeDesc: 'Direct from farmers',
        fairPricing: 'Fair Pricing',
        fairPricingDesc: 'Zero middleman markup',
      },
      stores: {
        availableTitle: 'Available Stores',
        subtitle: 'Tap on any store to view concerned products',
        searchPlaceholder: 'Search stores by name, city, state...',
        allStores: 'All Stores',
        farmingSocieties: 'Farming Societies',
        freeDelivery: 'Free Delivery',
        bulkSale: 'Bulk Wholesale',
        noStores: 'No stores found',
        noStoresDesc: 'Try a different search term or reset filters',
        resetFilters: 'Reset Filters',
      },
      catalog: {
        farmFreshCatalog: 'Farm Fresh Catalog',
        freeDeliveryAbove: 'Free delivery above ₹{{amount}}',
        deliveryZone: '{{radius}} km delivery zone',
        searchProducts: 'Search products in {{storeName}}...',
        categoriesTitle: 'Categories',
        viewAll: 'View all',
        allItems: 'All Items',
        freshFarmProduce: 'Fresh Farm Produce',
        showingCount: 'Showing {{count}} products available at {{storeName}}',
        noProducts: 'No products match your search',
        noProductsDesc: 'Try another keyword or select a different category',
        shopNow: 'Shop Now',
        festiveOffers: 'Special Festive Offers & Society Melas',
        harvestOffers: 'Special Harvest Offers',
        festiveSpecial: 'Festive Special',
        copyCode: 'Copy',
        copiedToast: 'Copied coupon code: {{code}}!',
      },
      product: {
        addToCart: 'Add to Cart',
        added: 'Added',
        outOfStock: 'Out of Stock',
        inStock: 'In Stock',
        bulkAvailable: 'Bulk Wholesale Available',
        freshHarvest: 'Harvested Today',
        pricePerUnit: '₹{{price}} / {{unit}}',
      },
      programs: {
        badge: 'Farming Society In Action',
        title: 'Store & Society Programs',
        subtitle: 'Real photos from our farmer training workshops, harvest melas & community welfare initiatives',
        allPrograms: 'All Programs',
        addPhotos: 'Add Photos',
      },
      contact: {
        manager: 'Manager',
        whatsApp: 'WhatsApp Store',
        call: 'Call Store',
        change: 'Change',
      },
      footer: {
        motto: 'FarmlyKart · Direct Farm-to-Home Marketplace',
        tagline: 'Secure online payments & transparent checkout pricing. Connecting households with local farming societies and farmer cooperatives.',
        compliance: 'Compliance & Consumer Protection',
        privacy: 'Privacy',
        terms: 'Terms',
        returns: 'Returns & Refunds',
        shipping: 'Shipping & Logistics',
        dpdp: 'DPDP Act',
        adminLogin: 'Store / Admin Login',
        statutory: 'Operated in accordance with applicable Indian E-Commerce & Consumer Protection guidelines.',
      },
      languageModal: {
        title: 'Choose Your Language',
        subtitle: 'Select your preferred regional language to browse farm produce and farming society updates.',
        close: 'Done',
        activeNotice: 'Language updated instantly',
      },
      cartPage: {
        title: 'Cart',
        itemsCount: 'Cart ({{count}} items)',
        singleItem: 'Cart (1 item)',
        clearAll: 'Clear all',
        emptyTitle: 'Your cart is empty',
        emptySubtitle: 'Add some fresh groceries or reorder from your previous purchases',
        browseProducts: 'Browse Products',
        continueShopping: 'Continue Shopping',
        orderSummary: 'Order Summary',
        itemsTotal: 'Items total',
        deliveryCharge: 'Delivery charge',
        free: 'FREE',
        freeDeliveryPromo: 'Add ₹{{amount}} more for free delivery',
        total: 'Total',
        proceedToCheckout: 'Proceed to Checkout',
        trackOrReorder: 'Track or Reorder with Order ID',
      },
      productDetail: {
        back: 'Back',
        backToProducts: 'Back to products',
        notFound: 'Product not found',
        soldPer: 'Sold per {{unit}}',
        quantity: 'Quantity',
        buyNow: 'Buy Now',
        shareProduct: 'Share this product',
        youMayAlsoLike: 'You may also like',
        upiSecure: 'Secure Payments',
        fastDelivery: 'Fast Delivery',
        farmerDirect: 'Farmer Direct',
        onlyLeft: 'Only {{count}} left',
      },
    },
  },
  te: {
    translation: {
      nav: {
        home: 'హోమ్',
        categories: 'వర్గాలు',
        saved: 'ఇష్టమైనవి',
        cart: 'కార్ట్',
        track: 'ఆర్డర్ ట్రాక్',
        search: 'వెతకండి',
        changeStore: 'మార్చండి',
        activeStore: 'ప్రస్తుత సంఘం',
        language: 'భాష',
        selectLanguage: 'భాషను ఎంచుకోండి',
      },
      hero: {
        badge: 'పొలం నుండి నేరుగా ఇంటికే',
        title: 'మీ సహకార రైతు సంఘాన్ని ఎంచుకోండి',
        description: 'తాజా పంట ఉత్పత్తులు మరియు సహకార సేకరణ వస్తువులను కొనుగోలు చేయడానికి మీ సమీప రైతు సంఘాన్ని ఎంచుకోండి.',
        availableCount: 'అందుబాటులో ఉన్న సంఘాలు',
        directDelivery: 'నేరుగా డెలివరీ',
        directDeliveryDesc: 'పొలాల నుండి తాజా పంట',
        residueFree: '100% రసాయన రహితం',
        residueFreeDesc: 'రైతుల నుండి నేరుగా',
        fairPricing: 'సరసమైన గిట్టుబాటు ధర',
        fairPricingDesc: 'దళారులు లేని రైతు బజార్',
      },
      stores: {
        availableTitle: 'అందుబాటులో ఉన్న రైతు సంఘాలు',
        subtitle: 'సంబంధిత ఉత్పత్తులను చూడటానికి ఏదైనా సంఘంపై క్లిక్ చేయండి',
        searchPlaceholder: 'సంఘం పేరు, ఊరు, జిల్లా ద్వారా వెతకండి...',
        allStores: 'అన్ని సంఘాలు',
        farmingSocieties: 'రైతు సహకార సంఘాలు',
        freeDelivery: 'ఉచిత డెలివరీ',
        bulkSale: 'టోకు / బల్క్ అమ్మకాలు',
        noStores: 'సంఘాలు ఏవీ కనుగొనబడలేదు',
        noStoresDesc: 'మరొక పదం ద్వారా వెతకండి లేదా ఫిల్టర్లను రీసెట్ చేయండి',
        resetFilters: 'ఫిల్టర్లు రీసెట్ చేయండి',
      },
      catalog: {
        farmFreshCatalog: 'తాజా సేంద్రీయ ఉత్పత్తుల కేటలాగ్',
        freeDeliveryAbove: '₹{{amount}} పైబడిన ఆర్డర్లపై ఉచిత డెలివరీ',
        deliveryZone: '{{radius}} కి.మీ పరిధిలో డెలివరీ',
        searchProducts: '{{storeName}} లో ఉత్పత్తులను వెతకండి...',
        categoriesTitle: 'ఉత్పత్తి వర్గాలు',
        viewAll: 'అన్నీ చూడండి',
        allItems: 'అన్ని ఉత్పత్తులు',
        freshFarmProduce: 'తాజా వ్యవసాయ ఉత్పత్తులు',
        showingCount: '{{storeName}} లో {{count}} ఉత్పత్తులు అందుబాటులో ఉన్నాయి',
        noProducts: 'మీరు వెతికిన ఉత్పత్తులు లభించలేదు',
        noProductsDesc: 'మరొక పేరుతో వెతకండి లేదా వేరే వర్గాన్ని ఎంచుకోండి',
        shopNow: 'ఇప్పుడే కొనండి',
        festiveOffers: 'ప్రత్యేక పండుగ ఆఫర్లు & రైతు మేళాలు',
        harvestOffers: 'ప్రత్యేక పంట పండుగ ఆఫర్లు',
        festiveSpecial: 'పండుగ ప్రత్యేక ఆఫర్',
        copyCode: 'కాపీ చేయండి',
        copiedToast: 'కూపన్ కోడ్ కాపీ అయింది: {{code}}!',
      },
      product: {
        addToCart: 'కార్ట్‌కు చేర్చండి',
        added: 'చేర్చబడింది',
        outOfStock: 'స్టాక్ అయిపోయింది',
        inStock: 'అందుబాటులో ఉంది',
        bulkAvailable: 'హోల్‌సేల్ అందుబాటులో ఉంది',
        freshHarvest: 'ఈరోజే కోసిన తాజా పంట',
        pricePerUnit: '₹{{price}} / {{unit}}',
      },
      programs: {
        badge: 'రైతు సంఘాల కార్యక్రమాలు',
        title: 'సంఘం కార్యక్రమాలు & ఫోటోలు',
        subtitle: 'రైతు శిక్షణ సదస్సులు, ధాన్యం సేకరణ & పండుగ మేళాల ప్రత్యక్ష చిత్రాలు',
        allPrograms: 'అన్ని కార్యక్రమాలు',
        addPhotos: 'ఫోటోలను జోడించండి',
      },
      contact: {
        manager: 'మేనేజర్',
        whatsApp: 'వాట్సాప్ స్టోర్',
        call: 'కాల్ చేయండి',
        change: 'మార్చండి',
      },
      footer: {
        motto: 'ఫార్మ్లీకార్ట్ · పొలం నుండి నేరుగా ఇంటికే మార్కెట్‌ప్లేస్',
        tagline: 'సురక్షిత ఆన్‌లైన్ చెల్లింపులు & పారదర్శక ధరలు. స్థానిక వ్యవసాయ సహకార సంఘాలను వినియోగదారులతో అనుసంధానిస్తుంది.',
        compliance: 'వినియోగదారుల హక్కులు & రక్షణ',
        privacy: 'గోప్యతా విధానం',
        terms: 'నిబంధనలు & షరతులు',
        returns: 'రిటర్న్ & రీఫండ్ విధానం',
        shipping: 'రవాణా & డెలివరీ విధానం',
        dpdp: 'డేటా రక్షణ చట్టం (DPDP)',
        adminLogin: 'రైతు సంఘం / అడ్మిన్ లాగిన్',
        statutory: 'వర్తించే భారతీయ ఇ-కామర్స్ & వినియోగదారుల రక్షణ నిబంధనలకు లోబడి నిర్వహించబడుతుంది.',
      },
      languageModal: {
        title: 'మీ భాషను ఎంచుకోండి',
        subtitle: 'తాజా వ్యవసాయ ఉత్పత్తులను మరియు రైతు సంఘం సమాచారాన్ని మీ మాతృభాషలో సులభంగా చూడండి.',
        close: 'పూర్తయింది',
        activeNotice: 'భాష వెంటనే మార్చబడింది',
      },
      cartPage: {
        title: 'షాపింగ్ కార్ట్',
        itemsCount: 'కార్ట్ ({{count}} వస్తువులు)',
        singleItem: 'కార్ట్ (1 వస్తువు)',
        clearAll: 'అన్నీ తొలగించండి',
        emptyTitle: 'మీ కార్ట్ ఖాళీగా ఉంది',
        emptySubtitle: 'రైతు సంఘం నుండి తాజా సరుకులను ఎంచుకోండి లేదా మునుపటి ఆర్డర్‌ను పునరావృతం చేయండి',
        browseProducts: 'ఉత్పత్తులను బ్రౌజ్ చేయండి',
        continueShopping: 'షాపింగ్ కొనసాగించండి',
        orderSummary: 'ఆర్డర్ సారాంశం',
        itemsTotal: 'వస్తువుల మొత్తం',
        deliveryCharge: 'డెలివరీ ఛార్జీ',
        free: 'ఉచితం',
        freeDeliveryPromo: 'ఉచిత డెలివరీ కోసం మరో ₹{{amount}} విలువైన సరుకులను చేర్చండి',
        total: 'మొత్తం చెల్లింపు',
        proceedToCheckout: 'చెల్లింపునకు కొనసాగండి',
        trackOrReorder: 'ఆర్డర్ ఐడీతో ట్రాక్ చేయండి లేదా మళ్లీ ఆర్డర్ చేయండి',
      },
      productDetail: {
        back: 'వెనుకకు',
        backToProducts: 'ఉత్పత్తుల జాబితాకు వెళ్లండి',
        notFound: 'ఉత్పత్తి కనుగొనబడలేదు',
        soldPer: 'యూనిట్: ప్రతి {{unit}}',
        quantity: 'పరిమాణం (క్వాంటిటీ)',
        buyNow: 'ఇప్పుడే కొనండి',
        shareProduct: 'ఈ ఉత్పత్తిని షేర్ చేయండి',
        youMayAlsoLike: 'మీకు నచ్చగల ఇతర తాజా ఉత్పత్తులు',
        upiSecure: 'సురక్షిత చెల్లింపులు',
        fastDelivery: 'వేగవంతమైన డెలివరీ',
        farmerDirect: 'రైతుల నుండి నేరుగా',
        onlyLeft: 'ఇంకా {{count}} మాత్రమే మిగిలి ఉన్నాయి',
      },
    },
  },
};

const SAVED_LANG_KEY = 'farmlykart_language';

const getInitialLanguage = (): string => {
  if (typeof window === 'undefined') return 'te';
  try {
    const saved = localStorage.getItem(SAVED_LANG_KEY);
    if (saved && ['en', 'te'].includes(saved)) {
      return saved;
    }
    // Check browser languages preferring Telugu
    const navLangs = navigator.languages || [navigator.language || ''];
    for (const l of navLangs) {
      const lower = l.toLowerCase();
      if (lower.startsWith('te')) return 'te';
      if (lower.startsWith('en')) return 'en';
    }
  } catch (err) {
    console.warn('[i18n] Error detecting language:', err);
  }
  return 'te'; // Default to Telugu for farming communities
};

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: getInitialLanguage(),
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false, // React already safe from XSS
    },
  });

// Keep document lang in sync
if (typeof document !== 'undefined') {
  document.documentElement.lang = i18n.language || 'te';
}

i18n.on('languageChanged', (lng) => {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SAVED_LANG_KEY, lng);
    } catch {
      // Ignore local storage error
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lng;
    }
    window.dispatchEvent(new CustomEvent('farmlykart_language_changed', { detail: { language: lng } }));
  }
});

export default i18n;
