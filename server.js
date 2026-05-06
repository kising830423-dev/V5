import 'dotenv/config';
import express from 'express';
import fetch from 'node-fetch';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const {
  PAYPAL_CLIENT_ID,
  PAYPAL_CLIENT_SECRET,
  PAYPAL_MERCHANT_ID,
  DOMAINS = 'example.com',
  PORT = 8888,
} = process.env;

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
  if (!PAYPAL_CLIENT_ID || !PAYPAL_CLIENT_SECRET) {
    throw new Error('Missing API credentials');
  }
  const auth = Buffer.from(`${PAYPAL_CLIENT_ID}:${PAYPAL_CLIENT_SECRET}`).toString('base64');
  const response = await fetch(`${base}/v1/oauth2/token`, {
    method: 'POST',
    body: 'grant_type=client_credentials',
    headers: { Authorization: `Basic ${auth}` },
  });
  const data = await response.json();
  return data.access_token;
}

async function generateClientToken() {
  if (!PAYPAL_CLIENT_ID || !PAYPAL_CLIENT_SECRET) {
    throw new Error('Missing API credentials');
  }
  const auth = Buffer.from(`${PAYPAL_CLIENT_ID}:${PAYPAL_CLIENT_SECRET}`).toString('base64');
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
  const auth = Buffer.from(`${PAYPAL_CLIENT_ID}:${PAYPAL_CLIENT_SECRET}`).toString('base64');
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

// Return client ID
app.get('/api/client-id', (req, res) => {
  res.json({
    clientId: PAYPAL_CLIENT_ID,
    merchantId: PAYPAL_MERCHANT_ID || '',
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

// Return id_token (for Save Payment vault returning payer)
app.get('/api/id-token', async (req, res) => {
  try {
    const customerId = req.query.customerId || 'lHDyWwAPxW';
    const idToken = await generateIdToken(customerId);
    res.json({ idToken });
  } catch (error) {
    console.error('Failed to generate id token:', error);
    res.status(500).json({ error: error.message });
  }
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
    const sdkUrl = `${sdkBase}/sdk/js?client-id=${PAYPAL_CLIENT_ID}&components=buttons,fastlane`;
    res.json({ sdkUrl, clientToken });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`PayPal SDK v5 Hub — http://localhost:${PORT}/`);
});
