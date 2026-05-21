module.exports = {
  apps: [{
    name: 'business-os',
    script: 'src/index.ts',
    interpreter: 'npx',
    interpreter_args: 'tsx',
    cwd: '/Users/june/business-os',
    watch: false,
    env: {
      PORT: 8293,
      NODE_ENV: 'production',
    },
    max_restarts: 10,
    restart_delay: 3000,
    log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
    error_file: '/Users/june/business-os/logs/err.log',
    out_file: '/Users/june/business-os/logs/out.log',
    merge_logs: true,
  }]
};
