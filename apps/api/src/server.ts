import { buildApp } from './app'
import { ConfigError, loadConfig } from './platform/config'

async function main(): Promise<void> {
  let config
  try {
    config = loadConfig(process.env)
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message)
      process.exit(1)
    }
    throw err
  }

  const app = await buildApp({ config })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      app.log.info({ signal }, 'shutting down')
      void app.close().then(() => process.exit(0))
    })
  }
  // Node would exit on this anyway. Report it first; Render then restarts the process.
  process.once('uncaughtException', (err) => {
    app.log.fatal({ err }, 'uncaught exception')
    app.reporter.error(err, { source: 'process' })
    void app.reporter.flush().finally(() => process.exit(1))
  })
  await app.listen({ host: config.HOST, port: config.PORT })
}

main().catch((err: unknown) => {
  console.error(err)
  process.exit(1)
})
