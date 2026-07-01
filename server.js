import 'dotenv/config';
import express from 'express';
import fetch from 'node-fetch';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const { PAYPAL_MERCHANT_ID, DOMAINS = 'example.com', PORT = 8888 } = process.env;

// Fallback to legacy PAYPAL_CLIENT_ID if region-prefixed vars are not set
const fallbackId     = process.env.PAYPAL_CLIENT_ID;
const fallbackSecret = process.env.PAYPAL_CLIENT_SECRET;

// All available regions
const REGIONS = {
  C2: { label: 'C2',            clientId: process.env.C2_CLIENT_ID || fallbackId, clientSecret: process.env.C2_CLIENT_SECRET || fallbackSecret },
  NL: { label: 'Netherlands',   clientId: process.env.NL_CLIENT_ID || fallbackId, clientSecret: process.env.NL_CLIENT_SECRET || fallbackSecret },
  US: { label: 'United States', clientId: process.env.US_CLIENT_ID || fallbackId, clientSecret: process.env.US_CLIENT_SECRET || fallbackSecret },
  DE: { label: 'Germany',       clientId: process.env.DE_CLIENT_ID || fallbackId, clientSecret: process.env.DE_CLIENT_SECRET || fallbackSecret },
  GB: { label: 'UK',            clientId: process.env.GB_CLIENT_ID || fallbackId, clientSecret: process.env.GB_CLIENT_SECRET || fallbackSecret },
};

let activeRegion = process.env.ACTIVE_REGION || 'GB';

function creds() {
  return REGIONS[activeRegion] || REGIONS.GB;
}

const base = 'https://api-m.sandbox.paypal.com';
const sdkBase = 'https://www.sandbox.paypal.com';
const app = express();

app.use(express.json());

// Serve hub page
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Serve component static files
app.use('/components', express.static(path.join(__dirname, 'components')));

/* ======================================================================
 * Auth helpers
 * ====================================================================== */

async function generateAccessToken() {
  const { clientId, clientSecret } = creds();
  if (!clientId || !clientSecret) throw new Error('Missing API credentials');
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const response = await fetch(`${base}/v1/oauth2/token`, {
    method: 'POST',
    body: 'grant_type=client_credentials',
    headers: { Authorization: `Basic ${auth}` },
  });
  const data = await response.json();
  return data.access_token;
}

async function generateClientToken() {
  const { clientId, clientSecret } = creds();
  if (!clientId || !clientSecret) throw new Error('Missing API credentials');
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const params = new URLSearchParams();
  params.append('grant_type', 'client_credentials');
  params.append('response_type', 'client_token');
  params.append('intent', 'sdk_init');
  params.append('domains[]', DOMAINS);

  const response = await fetch(`${base}/v1/oauth2/token`, {
    method: 'POST',
    body: params,
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });
  const data = await response.json();
  return data.access_token;
}

async function generateIdToken(customerId) {
  const { clientId, clientSecret } = creds();
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const params = new URLSearchParams();
  params.append('grant_type', 'client_credentials');
  params.append('response_type', 'id_token');
  if (customerId) {
    params.append('target_customer_id', customerId);
  }

  const response = await fetch(`${base}/v1/oauth2/token`, {
    method: 'POST',
    body: params,
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });
  const data = await response.json();
  return data.id_token;
}

/* ======================================================================
 * API endpoints
 * ====================================================================== */

// Region switching
app.get('/api/regions', (req, res) => {
  res.json({
    active: activeRegion,
    regions: Object.entries(REGIONS).map(([key, r]) => ({ key, label: r.label })),
  });
});

app.post('/api/switch-region', (req, res) => {
  const { region } = req.body;
  if (!REGIONS[region]) return res.status(400).json({ error: 'Unknown region' });
  activeRegion = region;
  console.log(`[Region] switched to ${region}`);
  res.json({ active: activeRegion, clientId: creds().clientId });
});

// Return client ID
app.get('/api/client-id', (req, res) => {
  res.json({
    clientId: creds().clientId,
    merchantId: PAYPAL_MERCHANT_ID || '',
    region: activeRegion,
  });
});

// Return client token (for Fastlane, Google Pay, Apple Pay)
app.get('/api/client-token', async (req, res) => {
  try {
    const clientToken = await generateClientToken();
    res.json({ clientToken });
  } catch (error) {
    console.error('Failed to generate client token:', error);
    res.status(500).json({ error: error.message });
  }
});

// Default demo customer that already has a vaulted payment method (for demo mode B)
const DEMO_CUSTOMER_ID = 'WlDwQeDWtY';

// Return id_token (for Save Payment vault returning payer)
// No customerId → unscoped token (clean new buyer, mode A)
// customerId provided → scoped token (returning buyer / demo customer, mode B)
app.get('/api/id-token', async (req, res) => {
  try {
    const customerId = req.query.customerId || null;
    const idToken = await generateIdToken(customerId);
    res.json({ idToken });
  } catch (error) {
    console.error('Failed to generate id token:', error);
    res.status(500).json({ error: error.message });
  }
});

// Expose the demo customer id so the frontend can offer it as a quick option
app.get('/api/demo-customer', (req, res) => {
  res.json({ demoCustomerId: DEMO_CUSTOMER_ID });
});

// Create order — Standard / Advanced / Save Payment
app.post('/api/orders', async (req, res) => {
  try {
    const accessToken = await generateAccessToken();
    const { payload } = req.body;

    // If client sends a custom payload, use it; otherwise use default
    const orderPayload = payload || {
      intent: 'CAPTURE',
      purchase_units: [
        {
          amount: {
            currency_code: 'USD',
            value: '100.00',
          },
        },
      ],
    };

    const response = await fetch(`${base}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        // Required when payment_source is specified (e.g. vault_id MIT charge)
        'PayPal-Request-Id': `order-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      },
      body: JSON.stringify(orderPayload),
    });
    const data = await response.json();
    res.status(response.status).json(data);
  } catch (error) {
    console.error('Failed to create order:', error);
    res.status(500).json({ error: 'Failed to create order.' });
  }
});

// Get order
app.get('/api/orders/:orderID', async (req, res) => {
  try {
    const accessToken = await generateAccessToken();
    const response = await fetch(`${base}/v2/checkout/orders/${req.params.orderID}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await response.json();
    res.status(response.status).json(data);
  } catch (error) {
    console.error('Failed to get order:', error);
    res.status(500).json({ error: 'Failed to get order.' });
  }
});

// Capture order
app.post('/api/orders/:orderID/capture', async (req, res) => {
  try {
    const accessToken = await generateAccessToken();
    const response = await fetch(`${base}/v2/checkout/orders/${req.params.orderID}/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });
    const data = await response.json();
    res.status(response.status).json(data);
  } catch (error) {
    console.error('Failed to capture order:', error);
    res.status(500).json({ error: 'Failed to capture order.' });
  }
});

// Capture alias used by BOPIS frontend
app.post('/api/orders/capture', async (req, res) => {
  try {
    const { orderID } = req.body;
    const accessToken = await generateAccessToken();
    const response = await fetch(`${base}/v2/checkout/orders/${orderID}/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` }
    });
    const data = await response.json();
    // Log full response for debugging
    if (data.name === 'UNPROCESSABLE_ENTITY' || !data.status) {
      console.error('[capture] FAILED:', JSON.stringify(data, null, 2));
    }
    const pu         = data.purchase_units?.[0];
    const isPickup   = pu?.shipping?.type === 'PICKUP_IN_STORE';
    const storeName  = isPickup ? pu?.shipping?.name?.full_name || '' : '';
    const pickupCode = isPickup
      ? 'PICK-' + Math.random().toString(36).slice(2,6).toUpperCase()
      : null;
    console.log('[capture]', orderID, data.status, isPickup ? `PICKUP storeName:${storeName} pickupCode:${pickupCode}` : 'DELIVERY');
    res.json({ ...data, pickupCode, isPickup, storeName,
               _details: data.details || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── BOPIS: Create order with shipping options ────────────────────────────────
app.get('/api/config', (req, res) => {
  res.json({ clientId: creds().clientId });
});

app.post('/api/bopis/create-order', async (req, res) => {
  try {
    const { productPrice, shippingCost, total, currency,
            isPickup, storeName, storeAddress } = req.body;

    const accessToken  = await generateAccessToken();

    const orderPayload = {
      intent: 'CAPTURE',
      purchase_units: [{
        custom_id: isPickup ? storeName : null,
        description: isPickup ? `Pick up at ${storeName}` : 'Delivery order',
        amount: {
          currency_code: currency,
          value: total,
          breakdown: {
            item_total: { currency_code: currency, value: productPrice },
            shipping:   { currency_code: currency, value: shippingCost }
          }
        },
        items: [{
          name: 'Wireless Headphones Pro',
          unit_amount: { currency_code: currency, value: productPrice },
          quantity: '1',
          category: 'PHYSICAL_GOODS'
        }],
        // Pickup: PICKUP_IN_STORE + store address | Delivery: empty (buyer enters address)
        shipping: isPickup ? {
          type: 'PICKUP_IN_STORE',
          name: { full_name: storeName },
          address: storeAddress
        } : {}
      }],
      payment_source: {
        paypal: {
          experience_context: {
            user_action: 'PAY_NOW',
            // Pickup: lock to store address | Delivery: let buyer choose address
            shipping_preference: isPickup ? 'SET_PROVIDED_ADDRESS' : 'GET_FROM_FILE',
            return_url: 'https://example.com/return',
            cancel_url: 'https://example.com/cancel'
          }
        }
      }
    };

    console.log('[BOPIS] createOrder:', JSON.stringify(orderPayload, null, 2));

    const response = await fetch(`${base}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'PayPal-Request-Id': `bopis-${Date.now()}`
      },
      body: JSON.stringify(orderPayload)
    });

    const order = await response.json();
    if (!order.id) {
      console.error('[BOPIS] create FAILED:', JSON.stringify(order, null, 2));
      return res.status(400).json({ error: order.message || 'Order creation failed', details: order.details || order });
    }
    const payerActionUrl = order.links?.find(l => l.rel === 'payer-action')?.href || '';
    console.log('[BOPIS] created:', order.id, order.status, 'payerAction:', payerActionUrl ? 'OK' : 'missing');
    res.json({ id: order.id, payerActionUrl });
  } catch (err) {
    console.error('[BOPIS] create-order error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── BOPIS: Check order status and auto-capture if APPROVED ───────────────────
app.post('/api/bopis/check-and-capture', async (req, res) => {
  try {
    const { orderID } = req.body;
    const token = await generateAccessToken();
    const orderRes = await fetch(`${base}/v2/checkout/orders/${orderID}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const order = await orderRes.json();
    if (order.status === 'APPROVED' || order.status === 'COMPLETED') {
      // Capture
      const capRes = await fetch(`${base}/v2/checkout/orders/${orderID}/capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`,
                   'PayPal-Request-Id': `qr-capture-${orderID}` }
      });
      const capData = await capRes.json();
      if (capData.status === 'COMPLETED') {
        const pu = capData.purchase_units?.[0];
        const isPickup = pu?.shipping?.type === 'PICKUP_IN_STORE';
        const storeName = isPickup ? pu?.shipping?.name?.full_name || '' : '';
        const pickupCode = isPickup
          ? 'PICK-' + Math.random().toString(36).slice(2,6).toUpperCase()
          : null;
        console.log('[QR capture]', orderID, 'COMPLETED', isPickup ? `PICKUP ${pickupCode}` : 'DELIVERY');
        return res.json({ status: 'COMPLETED', isPickup, storeName, pickupCode,
                          captureId: pu?.payments?.captures?.[0]?.id });
      }
      return res.json({ status: capData.status, error: capData.details });
    }
    res.json({ status: order.status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fastlane transaction (create order with payment token)
app.post('/api/fastlane/transaction', async (req, res) => {
  try {
    const { paymentToken, shippingAddress } = req.body;
    const accessToken = await generateAccessToken();

    const { fullName } = shippingAddress?.name ?? {};
    const { countryCode, nationalNumber } = shippingAddress?.phoneNumber ?? {};
    const payload = {
      intent: 'CAPTURE',
      payment_source: {
        card: {
          single_use_token: paymentToken.id,
          attributes: {
            verification: { method: 'SCA_ALWAYS' },
          },
        },
      },
      purchase_units: [
        {
          amount: { currency_code: 'USD', value: '110.00' },
          ...(shippingAddress && {
            shipping: {
              type: 'SHIPPING',
              ...(fullName && { name: { full_name: fullName } }),
              address: {
                address_line_1: shippingAddress.address.addressLine1,
                address_line_2: shippingAddress.address.addressLine2,
                admin_area_2: shippingAddress.address.adminArea2,
                admin_area_1: shippingAddress.address.adminArea1,
                postal_code: shippingAddress.address.postalCode,
                country_code: shippingAddress.address.countryCode,
              },
              ...(countryCode && nationalNumber && {
                phone_number: {
                  country_code: countryCode,
                  national_number: nationalNumber,
                },
              }),
            },
          }),
        },
      ],
    };

    const response = await fetch(`${base}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        'PayPal-Request-Id': Date.now().toString(),
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    res.status(response.status).json({ result });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

// SDK URL helper for Fastlane
app.get('/api/fastlane/sdk-config', async (req, res) => {
  try {
    const clientToken = await generateClientToken();
    const sdkUrl = `${sdkBase}/sdk/js?client-id=${creds().clientId}&components=buttons,fastlane`;
    res.json({ sdkUrl, clientToken });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`PayPal SDK v5 Hub — http://localhost:${PORT}/`);
});
