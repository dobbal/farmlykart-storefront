import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, RotateCcw, ShieldCheck, Scale, Truck, Award, Mail } from 'lucide-react';

export type LegalDocument = 'contact' | 'privacy' | 'returns' | 'terms' | 'shipping' | 'data' | 'compliance';

const LEGAL_TABS: Array<{ id: LegalDocument; label: string; path: string }> = [
  { id: 'contact', label: 'Contact Us', path: '/contact' },
  { id: 'compliance', label: 'Compliance & Protection', path: '/compliance' },
  { id: 'privacy', label: 'Privacy Policy', path: '/privacy' },
  { id: 'terms', label: 'Terms of Service', path: '/terms' },
  { id: 'returns', label: 'Returns & Refunds', path: '/returns' },
  { id: 'shipping', label: 'Shipping & Delivery', path: '/shipping' },
  { id: 'data', label: 'Data Policy (DPDP)', path: '/data-policy' },
];

const DOCUMENTS: Record<LegalDocument, {
  title: string;
  label: string;
  intro: string;
  icon: typeof ShieldCheck;
  sections: Array<{ heading: string; paragraphs: string[] }>;
}> = {
  contact: {
    title: 'Contact Us',
    label: 'Contact Us',
    intro: 'Reach out to NOAH AGRI for customer support, order assistance, cooperative onboarding, payment inquiries, or compliance escalations.',
    icon: Mail,
    sections: [
      {
        heading: 'Official Business & Support Contact',
        paragraphs: [
          'Organization: NOAH AGRI',
          'Email: info@noahexim.com',
          'For order-specific questions, please include your Order ID and registered mobile number so our team can assist you promptly.',
        ],
      },
      {
        heading: 'Grievance Redressal & Escalations',
        paragraphs: [
          'All consumer complaints, refund escalations, and data privacy requests are handled by the NOAH AGRI Consumer Care & Compliance Desk at info@noahexim.com.',
          'We acknowledge consumer inquiries within 48 hours and work with member cooperative stores for prompt resolution.',
        ],
      },
    ],
  },
  compliance: {
    title: 'Statutory Compliance & Grievance Redressal',
    label: 'Compliance',
    intro: 'FarmlyKart (operated by NOAH AGRI) is committed to transparent e-commerce practices in accordance with applicable Consumer Protection (E-Commerce) Rules, 2020, the Information Technology Act, 2000, and the Digital Personal Data Protection Act, 2023.',
    icon: Award,
    sections: [
      {
        heading: '1. Grievance Redressal Mechanism (E-Commerce Rules, 2020)',
        paragraphs: [
          'In accordance with the Consumer Protection (E-Commerce) Rules, 2020, NOAH AGRI maintains a Consumer Grievance Redressal & Compliance Helpdesk to address customer queries, order escalations, and fulfillment assistance.',
          'Operating Entity & Grievance Desk: NOAH AGRI — Consumer Care & Compliance Division',
          'Official Support & Escalations Email: info@noahexim.com',
          'Timelines: Consumer complaints are acknowledged within forty-eight (48) hours and addressed within one (1) month from the date of receipt.',
        ],
      },
      {
        heading: '2. Product Quality, Packaging & Seller Disclosures',
        paragraphs: [
          'Fresh produce and agricultural goods listed on FarmlyKart are sourced, packed, and fulfilled by participating local farming societies and cooperative stores.',
          'Each participating store is responsible for product quality, accurate net quantity disclosures, freshness standards, and compliance with applicable local trade and food-handling regulations.',
        ],
      },
      {
        heading: '3. Transparent Pricing & Checkout Charges',
        paragraphs: [
          'Product listings clearly state the unit quantity (such as kg, g, litre, ml, or unit count) and selling price.',
          'Any applicable delivery costs, convenience fees, or payment platform charges are itemized clearly in the order summary prior to checkout confirmation.',
        ],
      },
      {
        heading: '4. Delivery Partner & Logistics Protocol',
        paragraphs: [
          'Hyperlocal deliveries fulfilled through participating cooperative fleets or partner logistics networks follow safe handling standards.',
          'Where enabled, riders verify the 4-digit Delivery Handover OTP with the customer prior to completing doorstep handover.',
        ],
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    label: 'Privacy',
    intro: 'FarmlyKart enables shoppers to buy from local farming societies, producer cooperatives, and farmer collectives. This policy explains what information is collected and how it is protected under the Digital Personal Data Protection Act, 2023.',
    icon: ShieldCheck,
    sections: [
      {
        heading: 'Account sign-in & checkout information',
        paragraphs: [
          'You may browse stores and products freely, and you are asked to sign in with an email account at checkout so your orders and payments are linked securely to you.',
          'When placing an order, we collect only the details necessary to fulfill and deliver your package: your account email, name, contact mobile number, delivery address, pincode, optional delivery notes, and payment transaction reference ID.',
        ],
      },
      {
        heading: 'How your order information is used & purpose limitation',
        paragraphs: [
          'Your mobile number and delivery details are shared exclusively with the fulfilling store team and assigned delivery partner preparing and delivering your order.',
          'We use your mobile number to verify order tracking via our secure matching system, preventing unauthorized parties from viewing your delivery address or contact details.',
          'We do not sell, rent, or trade your personal information to third-party advertisers or data brokers.',
        ],
      },
      {
        heading: 'Payment security & authorized payment gateways',
        paragraphs: [
          'Online payments are processed securely through authorized third-party payment gateway partners enabled on the platform (supporting UPI, debit/credit cards, net banking, and wallets).',
          'FarmlyKart never asks for, handles, or stores your UPI PIN, debit/credit card numbers, CVV, or net banking passwords. Payment verification is completed securely through the payment gateway.',
        ],
      },
      {
        heading: 'Client-side data storage',
        paragraphs: [
          'To provide a convenient shopping experience, your current cart, active store preference, saved wishlist items, and active sign-in session are stored locally in your web browser. You may sign out or clear this data anytime via your browser settings.',
        ],
      },
      {
        heading: 'Grievance Redressal & Data Deletion Requests',
        paragraphs: [
          'For any questions regarding your order data or to request record deletion after fulfillment, please contact NOAH AGRI at info@noahexim.com or reach out to the store manager directly.',
        ],
      },
    ],
  },
  returns: {
    title: 'Return & Refund Policy',
    label: 'Returns & Refunds',
    intro: 'Because agricultural produce is perishable, return and refund requests are handled transparently with the fulfilling store in compliance with applicable consumer protection norms.',
    icon: RotateCcw,
    sections: [
      {
        heading: 'Fresh farm harvest & perishable goods',
        paragraphs: [
          'Fresh vegetables, fruits, leafy greens, dairy, and farm produce are perishable items. Once delivered and accepted, they are generally not returnable for change of mind.',
          'We recommend inspecting your order upon doorstep delivery before confirming handover.',
        ],
      },
      {
        heading: 'Damaged, missing, or quality issues',
        paragraphs: [
          'If any item in your order arrives damaged, missing, spoiled, or incorrect, please notify the store within 24 hours of delivery.',
          'You can contact the cooperative store manager directly via WhatsApp or phone (listed in your order tracking receipt) with your Order ID and photos of the affected item.',
          'Upon verification, the store will arrange a replacement, issue store credit, or initiate a refund to your original payment method.',
        ],
      },
      {
        heading: 'Order cancellations',
        paragraphs: [
          'You may cancel your order before the store confirms and begins packing your produce.',
          'Once produce has been weighed, packed, or dispatched for delivery, orders cannot be cancelled.',
        ],
      },
      {
        heading: 'Refund processing timelines',
        paragraphs: [
          'Approved refunds are initiated to the original payment method used at checkout and typically reflect within 5 to 7 business days depending on your bank or payment gateway.',
          'FarmlyKart and participating stores do not issue cash refunds.',
        ],
      },
    ],
  },
  terms: {
    title: 'Terms of Service',
    label: 'Terms of Service',
    intro: 'These Terms of Service govern your use of the FarmlyKart marketplace (operated by NOAH AGRI) for discovering local agricultural cooperatives and ordering farm produce.',
    icon: Scale,
    sections: [
      {
        heading: '1. Platform relationship & cooperative identity',
        paragraphs: [
          'FarmlyKart is a digital technology platform operated by NOAH AGRI that enables local farming societies, farmer producer cooperatives, and member stores to offer agricultural produce online.',
          'Each store operates autonomously, setting its own catalog, delivery radius, and product pricing.',
        ],
      },
      {
        heading: '2. Product listings, harvest weights & pricing',
        paragraphs: [
          'Produce listings reflect seasonal availability. Minor variations in shape, size, color, and weight are natural characteristics of agricultural produce.',
          'Product prices and any applicable delivery, convenience, or payment platform fees are clearly displayed at checkout prior to order confirmation.',
        ],
      },
      {
        heading: '3. Orders, payment & verification',
        paragraphs: [
          'Customers sign in at checkout and provide accurate contact and delivery information before completing payment.',
          'Payments are processed through authorized payment gateways enabled on the platform (such as UPI, cards, net banking, or wallets) and verified server-side before order confirmation.',
          'Submitting fraudulent payment claims or unauthorized chargebacks is prohibited under applicable law and may result in order cancellation.',
        ],
      },
      {
        heading: '4. Limitation of liability',
        paragraphs: [
          'While NOAH AGRI maintains the FarmlyKart platform, product quality and order fulfillment remain the responsibility of the fulfilling store.',
          'In no event shall NOAH AGRI or FarmlyKart be liable for indirect, incidental, or consequential damages arising from service usage beyond the value of the order placed.',
        ],
      },
    ],
  },
  shipping: {
    title: 'Shipping & Delivery Policy',
    label: 'Shipping & Delivery',
    intro: 'Learn how our local farmer cooperatives pack, dispatch, and deliver farm-fresh harvest directly to your doorstep in eco-friendly crates.',
    icon: Truck,
    sections: [
      {
        heading: 'Local delivery zones & radius',
        paragraphs: [
          'Each cooperative store serves a defined local geographical area (typically 5 km to 25 km from the society warehouse or collection center) to ensure harvest arrives crisp and fresh.',
          'Delivery availability is validated automatically based on your delivery pincode and address.',
        ],
      },
      {
        heading: 'Customizable delivery options & pricing',
        paragraphs: [
          'Cooperative stores offer customizable delivery options: subsidized Shared Cooperative Delivery (pooled batch route with neighboring farm orders) or Full Dedicated Dispatch (express single-customer courier).',
          'Delivery charges are customized dynamically by each store based on cart value slabs, free delivery thresholds (e.g. 100% FREE delivery on orders above ₹399 - ₹599), and item handling rules.',
        ],
      },
      {
        heading: 'Delivery partner integration & contactless OTP verification',
        paragraphs: [
          'Orders are dispatched through verified delivery partners including Shadowfax, Porter, Dunzo, Borzo, Shiprocket, or dedicated Farming Society Fleets.',
          'Once dispatched, customers receive live tracking with consignment waybill numbers, assigned rider details, and real-time route radar updates.',
          'For consumer protection, our delivery runner will request your 4-digit Delivery OTP before handing over your package.',
        ],
      },
    ],
  },
  data: {
    title: 'Data Protection Policy (DPDP Act 2023)',
    label: 'Data Policy',
    intro: 'This policy describes how FarmlyKart safeguards data integrity, operational logs, and customer privacy across all cooperative transactions in accordance with India’s Digital Personal Data Protection Act, 2023.',
    icon: FileText,
    sections: [
      {
        heading: 'Data minimization principle',
        paragraphs: [
          'FarmlyKart collects only the bare minimum data required to deliver your groceries. We never ask for government IDs, Aadhaar numbers, biometric data, credit cards, or passwords.',
          'Customer details are stored with strict access controls accessible only to authorized cooperative store managers handling order dispatch.',
        ],
      },
      {
        heading: 'Secure mobile number matching & two-factor tracking',
        paragraphs: [
          'Order tracking records require matching the registered 10-digit mobile number with the Order ID. This guarantees that third parties cannot snoop on your delivery address, phone number, or purchased items.',
        ],
      },
      {
        heading: 'Data retention & deletion requests',
        paragraphs: [
          'Operational transaction records are archived solely for accounting, tax compliance, and dispute-resolution purposes in compliance with applicable Indian commercial laws.',
          'Customers may request correction or deletion of their contact data by contacting NOAH AGRI at info@noahexim.com.',
        ],
      },
    ],
  },
};

export function LegalPage({ document }: { document: LegalDocument }) {
  const content = DOCUMENTS[document];
  const Icon = content.icon;

  return (
    <div className="min-h-screen bg-gray-100 px-4 py-6">
      <main className="mx-auto max-w-2xl overflow-hidden rounded-3xl bg-white shadow-sm">
        {/* Top Header */}
        <div className="border-b border-gray-100 bg-gradient-to-br from-emerald-50 via-white to-amber-50 px-5 py-7 sm:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:text-emerald-800"
          >
            <ArrowLeft className="h-4 w-4" /> Back to FarmlyKart
          </Link>

          {/* Document Tabs */}
          <div className="mt-5 flex gap-1.5 overflow-x-auto scrollbar-hide pb-1 -mx-1 px-1">
            {LEGAL_TABS.map((tab) => {
              const active = tab.id === document;
              return (
                <Link
                  key={tab.id}
                  to={tab.path}
                  className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${
                    active
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white text-gray-600 border border-gray-200 hover:border-emerald-300'
                  }`}
                >
                  {tab.label}
                </Link>
              );
            })}
          </div>

          <div className="mt-6 flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
              <Icon className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">
                FarmlyKart · Legal & Policies
              </p>
              <h1 className="mt-1 text-2xl font-black tracking-tight text-gray-900 sm:text-3xl">
                {content.title}
              </h1>
              <p className="mt-2 text-xs text-gray-500">Effective Date: October 2026 · Compliant with Indian E-Commerce Rules</p>
            </div>
          </div>
          <p className="mt-5 text-sm leading-relaxed text-gray-700">{content.intro}</p>
        </div>

        {/* Content Sections */}
        <div className="space-y-7 px-5 py-7 sm:px-8">
          {content.sections.map((section) => (
            <section key={section.heading} className="space-y-2">
              <h2 className="text-base font-extrabold text-gray-900">{section.heading}</h2>
              <div className="space-y-2.5">
                {section.paragraphs.map((paragraph, idx) => (
                  <p key={idx} className="text-xs leading-relaxed text-gray-600 sm:text-sm">
                    {paragraph}
                  </p>
                ))}
              </div>
            </section>
          ))}
        </div>

        {/* Footer with links to all legal policies */}
        <footer className="border-t border-gray-100 bg-gray-50 px-5 py-5 sm:px-8 space-y-2.5">
          <p className="text-xs leading-5 text-gray-500">
            Operated by NOAH AGRI · Email:{' '}
            <a href="mailto:info@noahexim.com" className="underline decoration-gray-300 hover:text-gray-700">
              info@noahexim.com
            </a>
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-semibold text-emerald-700">
            {LEGAL_TABS.map((tab) => (
              <Link key={tab.id} to={tab.path} className="hover:text-emerald-800 hover:underline">
                {tab.label}
              </Link>
            ))}
          </div>
        </footer>
      </main>
    </div>
  );
}
