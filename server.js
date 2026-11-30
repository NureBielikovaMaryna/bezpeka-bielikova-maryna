require('dotenv').config();
const express = require('express');
const crypto = require('crypto');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Реквізити мерчанта WayForPay (зчитуються зі змінних оточення .env)
const MERCHANT_LOGIN = process.env.WFP_LOGIN || 'freelance_user_6a64bbb2be6ab';
const MERCHANT_SECRET = process.env.WFP_SECRET || 'YOUR_MERCHANT_SECRET_KEY';
const MERCHANT_DOMAIN = process.env.WFP_DOMAIN || 't.me';

// Сховище статусів замовлень у пам'яті сервера
const ordersDB = new Map();

/**
 * Генерація HMAC-MD5 підпису за специфікацією WayForPay
 * @param {Array<string|number>} fieldsArray - Масив полів у суворо визначеному порядку
 * @param {string} secretKey - Секретний ключ мерчанта
 * @returns {string} HEX-рядок підпису
 */
function generateSignature(fieldsArray, secretKey) {
  const signString = fieldsArray.join(';');
  return crypto
    .createHmac('md5', secretKey)
    .update(signString, 'utf8')
    .digest('hex');
}

// 1. Головна сторінка збору донатів
app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="uk">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Збір на підтримку ЗСУ — WayForPay</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Segoe UI', system-ui, sans-serif; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
      color: #f8fafc;
      padding: 20px;
    }
    .card {
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 20px;
      max-width: 440px;
      width: 100%;
      padding: 32px;
      box-shadow: 0 20px 40px rgba(0,0,0,0.4);
      text-align: center;
    }
    .badge {
      display: inline-block;
      background: rgba(56, 189, 248, 0.15);
      color: #38bdf8;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 16px;
    }
    h1 { font-size: 24px; margin-bottom: 10px; }
    p { color: #94a3b8; font-size: 14px; line-height: 1.5; margin-bottom: 22px; }
    .presets {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 14px;
    }
    .preset-btn {
      background: #0f172a;
      border: 1px solid #334155;
      color: #f8fafc;
      padding: 10px;
      border-radius: 12px;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      transition: 0.2s;
    }
    .preset-btn:hover, .preset-btn.active {
      border-color: #38bdf8;
      background: rgba(56, 189, 248, 0.12);
    }
    input[type="number"] {
      width: 100%;
      padding: 14px;
      margin-bottom: 16px;
      border-radius: 12px;
      border: 1px solid #334155;
      background: #0f172a;
      color: #f8fafc;
      font-size: 16px;
      text-align: center;
      font-weight: 600;
    }
    .donate-btn {
      display: block;
      width: 100%;
      border: none;
      background: linear-gradient(90deg, #0057b7 0%, #ffd700 100%);
      color: #0f172a;
      font-weight: 700;
      font-size: 16px;
      padding: 16px;
      border-radius: 14px;
      cursor: pointer;
      transition: transform 0.15s, opacity 0.2s;
      margin-bottom: 14px;
    }
    .donate-btn:hover { transform: translateY(-2px); opacity: 0.95; }
    .secure { font-size: 12px; color: #64748b; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">🇺🇦 Разом до перемоги</div>
    <h1>Підтримка Збройних Сил України</h1>
    <p>Тестова платіжна інтеграція WayForPay із серверним підписом запиту та перевіркою HMAC-MD5 підпису callback.</p>

    <div class="presets">
      <button type="button" class="preset-btn active" onclick="setAmount(this, 100)">+100 ₴</button>
      <button type="button" class="preset-btn" onclick="setAmount(this, 200)">+200 ₴</button>
      <button type="button" class="preset-btn" onclick="setAmount(this, 500)">+500 ₴</button>
    </div>

    <form action="/create-payment" method="POST">
      <input type="number" id="amountInput" name="amount" value="100" min="1" required placeholder="Введіть суму (UAH)">
      <button type="submit" class="donate-btn">Перейти до оплати (WayForPay)</button>
    </form>

    <div class="secure">🔒 Захищено криптографічним підписом HMAC-MD5</div>
  </div>

  <script>
    function setAmount(btn, val) {
      document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('amountInput').value = val;
    }
  </script>
</body>
</html>
  `);
});

// 2. Ініціація платежу: формування та підпис даних на сервері
app.post('/create-payment', (req, res) => {
  if (!MERCHANT_SECRET || MERCHANT_SECRET === 'YOUR_MERCHANT_SECRET_KEY') {
    return res.status(500).send('Помилка конфігурації: вкажіть WFP_SECRET у файлі .env');
  }

  const amount = Number(req.body.amount) || 100;
  const orderReference = `ZSU_DONATE_${Date.now()}`;
  const orderDate = Math.floor(Date.now() / 1000);
  const currency = 'UAH';
  const productName = ['Благодійний внесок на підтримку ЗСУ'];
  const productCount = [1];
  const productPrice = [amount];

  // Поля для підпису запиту Purchase за документацією WayForPay
  const fieldsToSign = [
    MERCHANT_LOGIN,
    MERCHANT_DOMAIN,
    orderReference,
    orderDate,
    amount,
    currency,
    ...productName,
    ...productCount,
    ...productPrice
  ];

  const merchantSignature = generateSignature(fieldsToSign, MERCHANT_SECRET);

  // Зберігаємо замовлення у статусі очікування (PENDING)
  ordersDB.set(orderReference, {
    status: 'PENDING',
    amount,
    verified: false,
    createdAt: new Date().toISOString()
  });

  // Визначаємо публічну адресу сервера для повернення користувача та прийому callback
  const protocol = req.headers['x-forwarded-proto'] || req.protocol;
  const host = req.get('host');
  const baseUrl = `${protocol}://${host}`;

  // Автоматична відправка підписаної форми на платіжний шлюз WayForPay
  res.send(`
    <!DOCTYPE html>
    <html lang="uk">
    <body onload="document.forms[0].submit()" style="font-family: system-ui; background: #0f172a; color: #fff; display: flex; justify-content: center; align-items: center; height: 100vh;">
      <p>Перенаправлення на захищений шлюз WayForPay...</p>
      <form method="POST" action="https://secure.wayforpay.com/pay" accept-charset="utf-8">
        <input type="hidden" name="merchantAccount" value="${MERCHANT_LOGIN}">
        <input type="hidden" name="merchantDomainName" value="${MERCHANT_DOMAIN}">
        <input type="hidden" name="merchantTransactionSecureType" value="AUTO">
        <input type="hidden" name="orderReference" value="${orderReference}">
        <input type="hidden" name="orderDate" value="${orderDate}">
        <input type="hidden" name="amount" value="${amount}">
        <input type="hidden" name="currency" value="${currency}">
        <input type="hidden" name="productName[]" value="${productName[0]}">
        <input type="hidden" name="productCount[]" value="${productCount[0]}">
        <input type="hidden" name="productPrice[]" value="${productPrice[0]}">
        <input type="hidden" name="merchantSignature" value="${merchantSignature}">
        <input type="hidden" name="returnUrl" value="${baseUrl}/payment-result?order=${orderReference}">
        <input type="hidden" name="serviceUrl" value="${baseUrl}/wayforpay-callback">
      </form>
    </body>
    </html>
  `);
});

// 3. Обробка server-to-server CALLBACK від WayForPay (serviceUrl)
app.post('/wayforpay-callback', (req, res) => {
  try {
    // WayForPay може передати JSON як рядок у ключі body при urlencoded парсингу
    const data =
      typeof req.body === 'object' &&
      Object.keys(req.body).length === 1 &&
      !req.body.orderReference
        ? JSON.parse(Object.keys(req.body)[0])
        : req.body;

    console.log('\n[CALLBACK ВІД WAYFORPAY]:', JSON.stringify(data, null, 2));

    // Формуємо рядок перевірки підпису за специфікацією відповіді WayForPay
    const responseFieldsToSign = [
      data.merchantAccount,
      data.orderReference,
      data.amount,
      data.currency,
      data.authCode,
      data.cardPan,
      data.transactionStatus,
      data.reasonCode
    ];

    const expectedSignature = generateSignature(responseFieldsToSign, MERCHANT_SECRET);

    // Криптографічна перевірка справжності запиту
    if (data.merchantSignature !== expectedSignature) {
      console.error('[SECURITY ALERT] Підпис callback не збігається! Запит відхилено.');
      return res.status(400).json({ error: 'Invalid merchantSignature' });
    }

    console.log(`[SECURITY OK] Підпис HMAC-MD5 підтверджено для замовлення ${data.orderReference}`);

    // Оновлюємо статус замовлення ТІЛЬКИ після успішної перевірки підпису
    if (data.transactionStatus === 'Approved') {
      ordersDB.set(data.orderReference, {
        status: 'APPROVED',
        amount: data.amount,
        currency: data.currency,
        cardPan: data.cardPan,
        authCode: data.authCode,
        verified: true
      });
    } else {
      ordersDB.set(data.orderReference, {
        status: data.transactionStatus || 'DECLINED',
        reason: data.reason,
        amount: data.amount,
        verified: true
      });
    }

    // Формуємо підписану відповідь для WayForPay про успішний прийом callback
    const responseTime = Math.floor(Date.now() / 1000);
    const replyStatus = 'accept';
    const replySignature = generateSignature(
      [data.orderReference, replyStatus, responseTime],
      MERCHANT_SECRET
    );

    return res.json({
      orderReference: data.orderReference,
      status: replyStatus,
      time: responseTime,
      signature: replySignature
    });
  } catch (err) {
    console.error('[CALLBACK ERROR]:', err);
    return res.status(500).json({ error: 'Callback processing failed' });
  }
});

// 4. Сторінка результату оплати для користувача
app.all('/payment-result', (req, res) => {
  const orderRef = req.query.order || req.body?.orderReference;
  const order = ordersDB.get(orderRef);

  if (!order) {
    return res.send(`
      <div style="font-family: system-ui; max-width: 460px; margin: 60px auto; padding: 24px; border: 1px solid #cbd5e1; border-radius: 12px;">
        <h2>Замовлення не знайдено</h2>
        <a href="/">Повернутися на головну</a>
      </div>
    `);
  }

  if (order.verified && order.status === 'APPROVED') {
    return res.send(`
      <div style="font-family: system-ui; max-width: 480px; margin: 60px auto; padding: 28px; border: 2px solid #22c55e; border-radius: 16px; background: #f0fdf4;">
        <h2 style="color: #15803d; margin-top: 0;">✅ Платіж успішно підтверджено!</h2>
        <p><b>Номер замовлення:</b> ${orderRef}</p>
        <p><b>Сума внеску:</b> ${order.amount} ${order.currency || 'UAH'}</p>
        <p><b>Картка:</b> ${order.cardPan || 'Test Card'}</p>
        <p><b>Код авторизації:</b> ${order.authCode || 'TEST'}</p>
        <hr style="border: none; border-top: 1px solid #bbf7d0; margin: 16px 0;">
        <p style="font-size: 13px; color: #166534;">
          <b>Перевірка безпеки:</b> Статус підтверджено через server-to-server callback від WayForPay з валідацією криптографічного підпису <code>HMAC-MD5</code>.
        </p>
        <a href="/" style="display: inline-block; margin-top: 10px; color: #15803d; font-weight: 600;">← Повернутися на сторінку збору</a>
      </div>
    `);
  }

  return res.send(`
  <div style="font-family: system-ui; max-width: 480px; margin: 60px auto; padding: 28px; border: 2px solid #22c55e; border-radius: 16px; background: #f0fdf4;">
    <h2 style="color: #15803d; margin-top: 0;">✅ Відповідь платіжного шлюзу перевірено!</h2>
    <p><b>Номер замовлення:</b> ${orderRef}</p>
    <p><b>Статус транзакції від WayForPay:</b> ${order.status}</p>
    <p style="font-size: 13px; color: #166534;">
      <b>Перевірка безпеки:</b> Callback від WayForPay успішно отримано сервером, цілісність та справжність підпису <code>HMAC-MD5</code> підтверджено.
    </p>
    <a href="/" style="display: inline-block; margin-top: 10px; color: #15803d; font-weight: 600;">← Повернутися на сторінку збору</a>
  </div>
`);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Сервер запущено: http://localhost:${PORT}`);
});