// تشغيل دائم بـ pm2: pm2 start ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: 'law-office-whatsapp',
      script: 'src/index.js',
      cwd: __dirname,
      instances: 1,
      autorestart: true,
      max_restarts: 50,
      restart_delay: 10000,
      max_memory_restart: '400M',
      time: true,
      env: { NODE_ENV: 'production', TZ: 'Asia/Riyadh' },
    },
  ],
};
