module.exports = {
  apps: [
    {
      name: 'businessos-api',
      cwd: '/root/business-os',
      script: '/root/business-os/node_modules/.bin/tsx',
      args: 'src/index.ts',
      env: {
        PORT: 8293,
        NODE_ENV: 'production',
      },
      watch: false,
      max_restarts: 10,
      restart_delay: 3000,
    },
    {
      name: 'businessos-h5',
      cwd: '/root/business-os/h5-admin',
      script: 'npm',
      args: 'run dev',
      env: {
        PORT: 9393,
      },
      watch: false,
      max_restarts: 10,
      restart_delay: 3000,
    },
  ],
};
