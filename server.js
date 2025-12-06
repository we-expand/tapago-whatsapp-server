const express = require('express');
const cors = require('cors');
const wppconnect = require('@wppconnect-team/wppconnect');
const QRCode = require('qrcode');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3000;

// Configurações
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

app.use(cors());
app.use(express.json());

let client = null;
let qrCodeData = null;
let isConnected = false;
let sessionName = 'tapago-session';

// Função para notificar o Supabase sobre mudanças de estado
async function notifySupabase(status, qr = null) {
  try {
    await axios.post(
      `${SUPABASE_URL}/functions/v1/make-server-d96fb0db/whatsapp-status`,
      { status, qr, timestamp: new Date().toISOString() },
      { headers: { 'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}` } }
    );
  } catch (error) {
    console.error('Erro ao notificar Supabase:', error.message);
  }
}

// Iniciar cliente WhatsApp
async function startWhatsAppClient() {
  try {
    console.log('🚀 A iniciar cliente WhatsApp...');
    
    client = await wppconnect.create({
      session: sessionName,
      catchQR: (base64Qr, asciiQR) => {
        console.log('📱 QR Code gerado!');
        qrCodeData = base64Qr;
        isConnected = false;
        notifySupabase('qr_ready', base64Qr);
      },
      statusFind: (statusSession, session) => {
        console.log('Status:', statusSession);
        if (statusSession === 'isLogged' || statusSession === 'qrReadSuccess') {
          isConnected = true;
          qrCodeData = null;
          notifySupabase('connected');
          console.log('✅ WhatsApp conectado com sucesso!');
        }
      },
      headless: true,
      devtools: false,
      useChrome: false,
      logQR: false
    });

    console.log('✅ Cliente WhatsApp iniciado!');
    return client;
  } catch (error) {
    console.error('❌ Erro ao iniciar cliente:', error);
    notifySupabase('error', null);
    throw error;
  }
}

// ROTAS DA API

// Health check
app.get('/health', (req, res) => {
  res.json({ 
    status: 'online',
    connected: isConnected,
    timestamp: new Date().toISOString()
  });
});

// Obter QR Code
app.get('/qrcode', async (req, res) => {
  if (isConnected) {
    return res.json({ connected: true, qr: null });
  }
  
  if (!qrCodeData) {
    return res.json({ connected: false, qr: null, message: 'QR Code ainda não gerado' });
  }
  
  res.json({ connected: false, qr: qrCodeData });
});

// Obter status da conexão
app.get('/status', (req, res) => {
  res.json({ 
    connected: isConnected,
    hasQR: !!qrCodeData,
    timestamp: new Date().toISOString()
  });
});

// Enviar mensagem
app.post('/send-message', async (req, res) => {
  const { phone, message } = req.body;
  
  if (!isConnected || !client) {
    return res.status(503).json({ 
      success: false, 
      error: 'WhatsApp não está conectado' 
    });
  }
  
  if (!phone || !message) {
    return res.status(400).json({ 
      success: false, 
      error: 'Telefone e mensagem são obrigatórios' 
    });
  }
  
  try {
    // Formatar número para padrão WhatsApp (ex: 351912345678@c.us)
    const formattedPhone = phone.replace(/\D/g, '') + '@c.us';
    
    await client.sendText(formattedPhone, message);
    
    console.log(`✅ Mensagem enviada para ${phone}`);
    
    res.json({ 
      success: true, 
      message: 'Mensagem enviada com sucesso',
      phone: formattedPhone
    });
  } catch (error) {
    console.error('❌ Erro ao enviar mensagem:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Desconectar
app.post('/disconnect', async (req, res) => {
  try {
    if (client) {
      await client.close();
      client = null;
      isConnected = false;
      qrCodeData = null;
      notifySupabase('disconnected');
      res.json({ success: true, message: 'Desconectado com sucesso' });
    } else {
      res.json({ success: true, message: 'Já estava desconectado' });
    }
  } catch (error) {
    console.error('Erro ao desconectar:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Iniciar servidor
app.listen(PORT, async () => {
  console.log(`🚀 Servidor rodando na porta ${PORT}`);
  console.log(`🌍 Ambiente: ${process.env.NODE_ENV || 'development'}`);
  
  // Iniciar cliente WhatsApp automaticamente
  try {
    await startWhatsAppClient();
  } catch (error) {
    console.error('Erro ao auto-iniciar WhatsApp:', error);
  }
});

// Tratamento de erros
process.on('unhandledRejection', (error) => {
  console.error('Unhandled Rejection:', error);
});

process.on('SIGTERM', async () => {
  console.log('SIGTERM recebido, a desligar...');
  if (client) {
    await client.close();
  }
  process.exit(0);
});
