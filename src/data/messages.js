// 롤링페이퍼 메시지. 이 파일을 직접 고칠 필요는 없어요.
// 진짜 메시지는 content/messages.json(비공개 저장소, 공개 저장소에는 올리지 않음)에 넣어요. README.md 참고.
// 그 파일이 없거나 비어 있으면 아래 더미 20개를 대신 보여 줘요.
// 메시지 i번째가 별 i번째에 붙어요. 별 개수는 메시지 수에 맞춰 정해져요(17~36개, src/data/constellation.js).
import { messages as realMessages } from 'virtual:messages'
import { LOCKED } from 'virtual:site-lock'

const dummyMessages = LOCKED
  ? []
  : Array.from({ length: 20 }, (_, i) => ({
      from: `친구 ${i + 1}`,
      text: `혜린아, 1년 동안 또래장 하느라 정말 고생 많았어! 더미 메시지 ${i + 1}번이야. 실제 메시지로 바꿔 줘.`,
    }))

export let messages = LOCKED
  ? []
  : (realMessages.length > 0 ? realMessages : dummyMessages).map((m, i) => ({
      id: i,
      from: m.from,
      text: m.text,
    }))

export function setUnlockedMessages(list) {
  messages = list.map((m, i) => ({
    id: m.id ?? i,
    from: m.from,
    text: m.text,
  }))
}
