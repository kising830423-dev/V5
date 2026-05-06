let paymentsClient = null, googlepayConfig = null;

async function getGooglePayConfig() {
  if (googlepayConfig === null) {
    googlepayConfig = await paypal.Googlepay().config();
    console.log('===== Google Pay Config Fetched =====');
  }
  return googlepayConfig;
}

async function getGooglePaymentDataRequest() {
  const { allowedPaymentMethods, merchantInfo, apiVersion, apiVersionMinor, countryCode } = await getGooglePayConfig();
  return {
    apiVersion,
    apiVersionMinor,
    allowedPaymentMethods,
    transactionInfo: getGoogleTransactionInfo(countryCode),
    merchantInfo,
    callbackIntents: ['PAYMENT_AUTHORIZATION'],
  };
}

function onPaymentAuthorized(paymentData) {
  return new Promise(function(resolve) {
    processPayment(paymentData)
      .then(() => resolve({ transactionState: 'SUCCESS' }))
      .catch(() => resolve({ transactionState: 'ERROR' }));
  });
}

function getGooglePaymentsClient() {
  if (paymentsClient === null) {
    paymentsClient = new google.payments.api.PaymentsClient({
      environment: 'TEST',
      paymentDataCallbacks: { onPaymentAuthorized },
    });
  }
  return paymentsClient;
}

async function onGooglePayLoaded() {
  const paymentsClient = getGooglePaymentsClient();
  const { allowedPaymentMethods, apiVersion, apiVersionMinor } = await getGooglePayConfig();
  const response = await paymentsClient.isReadyToPay({ allowedPaymentMethods, apiVersion, apiVersionMinor });
  if (response.result) addGooglePayButton();
}

function addGooglePayButton() {
  const paymentsClient = getGooglePaymentsClient();
  const button = paymentsClient.createButton({ onClick: onGooglePaymentButtonClicked });
  document.getElementById('container').appendChild(button);
}

function getGoogleTransactionInfo() {
  return {
    displayItems: [
      { label: 'Subtotal', type: 'SUBTOTAL', price: '0.09' },
      { label: 'Tax', type: 'TAX', price: '0.01' },
    ],
    currencyCode: 'USD',
    totalPriceStatus: 'FINAL',
    totalPrice: '0.10',
    totalPriceLabel: 'Total',
  };
}

async function onGooglePaymentButtonClicked() {
  const paymentDataRequest = await getGooglePaymentDataRequest();
  getGooglePaymentsClient().loadPaymentData(paymentDataRequest);
}

async function processPayment(paymentData) {
  const resultElement = document.getElementById('result');
  const modal = document.getElementById('resultModal');
  resultElement.innerHTML = '';

  try {
    const { id } = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payload: {
          intent: 'CAPTURE',
          purchase_units: [{ amount: { currency_code: 'USD', value: '0.10' } }],
        }
      }),
    }).then(res => res.json());

    console.log('===== Order Created =====');

    const { status } = await paypal.Googlepay().confirmOrder({
      orderId: id,
      paymentMethodData: paymentData.paymentMethodData,
    });

    if (status === 'PAYER_ACTION_REQUIRED') {
      console.log('===== Payer Action Required =====');
      await paypal.Googlepay().initiatePayerAction({ orderId: id });

      const orderResponse = await fetch(`/api/orders/${id}`).then(res => res.json());
      console.log('3DS Result:', orderResponse?.payment_source?.google_pay?.card?.authentication_result);

      modal.style.display = 'block';
      const captureResponse = await fetch(`/api/orders/${id}/capture`, { method: 'POST' }).then(res => res.json());
      console.log('===== Order Capture Completed =====');
      resultElement.innerHTML = prettyPrintJson.toHtml(captureResponse, { indent: 2 });
    } else {
      const response = await fetch(`/api/orders/${id}/capture`, { method: 'POST' }).then(res => res.json());
      console.log('===== Order Capture Completed =====');
      modal.style.display = 'block';
      resultElement.innerHTML = prettyPrintJson.toHtml(response, { indent: 2 });
    }

    return { transactionState: 'SUCCESS' };
  } catch (err) {
    console.error(err);
    return { transactionState: 'ERROR', error: { message: err.message } };
  }
}
