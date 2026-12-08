import readline from 'node:readline'

if (process.argv.slice(2).join(' ') !== 'app-server --listen stdio://') process.exit(2)
const send = (message) => process.stdout.write(JSON.stringify(message) + '\n')
const threadId = 'local-test-thread'
let turn = 0
let active = null

for await (const line of readline.createInterface({ input: process.stdin })) {
  const message = JSON.parse(line)
  const { id, method, params } = message
  const reply = result => send({ id, result })
  const error = message => send({ id, error: { message } })
  const emit = (method, params) => send({ method, params: { threadId, ...params } })
  const finish = () => {
    emit('turn/completed', { turn: { id: active, status: 'completed' } })
    active = null
  }
  if (method === 'initialize') reply({})
  else if (method === 'thread/start') {
    if (params.ephemeral !== true || params.sandbox !== 'workspace-write' || params.approvalPolicy !== 'on-request') error('unexpected thread configuration')
    else reply({ thread: { id: threadId, ephemeral: true } })
  } else if (method === 'turn/start') {
    if (active || params.threadId !== threadId || params.input[0].type !== 'text') { error('wrong turn target or input'); continue }
    active = 'turn-' + ++turn
    const text = params.input[0].text
    if (text === 'drop connection') process.exit(4)
    if (text === 'wait for close') continue
    if (text === 'fail') { active = null; error('model rejected this prompt'); continue }
    emit('item/agentMessage/delta', { turnId: active, delta: `before ack: ${text}` })
    if (text === 'complete before ack') { const id = active; finish(); reply({ turn: { id } }); continue }
    reply({ turn: { id: active } })
    if (text === 'approval') send({ id: 'approval-test', method: 'item/commandExecution/requestApproval', params: { threadId, turnId: active } })
  } else if (method === 'turn/steer') {
    if (params.threadId !== threadId || params.expectedTurnId !== active) { error('wrong follow-up target'); continue }
    emit('item/agentMessage/delta', { turnId: active, delta: '\n' + params.input[0].text })
    emit('item/agentMessage/delta', { threadId: 'wrong-thread', turnId: active, delta: 'unrelated output' })
    reply({ turnId: active })
    finish()
  } else if (id === 'approval-test') {
    emit('item/agentMessage/delta', { turnId: active, delta: '\napproval: ' + message.result?.decision })
    finish()
  }
}
