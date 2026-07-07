// linked-list.ts · 双向链表
// -----------------------------------------------------------------------------
// 贪吃蛇的身体用什么数据结构存？答案是【双向链表】。理由：
//
//   1. 每个 tick 头进尾出 —— 链表两端的增删都是 O(1)，而数组的"头插入"
//      (Array.unshift)是 O(n)
//   2. 蛇身按"链路"被理解 —— 当前节点知道前后邻居天然贴近这个心智模型
//      (后面 step-12 加食物变长后，每节要记住"前一节当时在哪"来跟随)
//   3. 不需要随机索引访问 —— 蛇身永远只在两端发生变化
//
// 实现是【教学精简版】：只保留 step-9~step-12 真正用到的方法：
//   - append / prepend     从两端加节点（O(1)）
//   - removeTail           从尾删（O(1)）
//   - forEach / [Symbol.iterator]  遍历（自撞检测、刷新 mesh 都要用）
//   - clear                重置游戏时清空
//   - head / tail / size   只读访问
//
// 不实现 insert(by index) / remove(by index) / getNode(by index) —— 贪吃蛇
// 用不到，加进来反而模糊"为什么需要链表"这件事。
// -----------------------------------------------------------------------------

export class ListNode<T> {
  data: T
  prev: ListNode<T> | null = null
  next: ListNode<T> | null = null

  constructor(data: T) {
    this.data = data
  }
}

export class LinkedList<T> {
  #head: ListNode<T> | null = null
  #tail: ListNode<T> | null = null
  #size = 0

  get head(): ListNode<T> | null { return this.#head }
  get tail(): ListNode<T> | null { return this.#tail }
  get size(): number { return this.#size }

  /** 加到链表尾部，O(1) */
  append(data: T): ListNode<T> {
    const node = new ListNode(data)
    if (this.#tail === null) {
      this.#head = node
      this.#tail = node
    } else {
      node.prev = this.#tail
      this.#tail.next = node
      this.#tail = node
    }
    this.#size++
    return node
  }

  /** 加到链表头部，O(1)。贪吃蛇头进就用这个 */
  prepend(data: T): ListNode<T> {
    const node = new ListNode(data)
    if (this.#head === null) {
      this.#head = node
      this.#tail = node
    } else {
      node.next = this.#head
      this.#head.prev = node
      this.#head = node
    }
    this.#size++
    return node
  }

  /** 从尾部弹出一个节点并返回它的 data，O(1)。贪吃蛇尾出就用这个 */
  removeTail(): T | null {
    if (this.#tail === null) return null
    const removed = this.#tail
    this.#tail = removed.prev
    if (this.#tail === null) {
      this.#head = null
    } else {
      this.#tail.next = null
    }
    removed.prev = null // 让 GC 能清掉 removed
    this.#size--
    return removed.data
  }

  /** 清空。重置游戏时用 */
  clear(): void {
    this.#head = null
    this.#tail = null
    this.#size = 0
  }

  /** 从头到尾遍历 */
  forEach(callback: (data: T, index: number) => void): void {
    let current = this.#head
    let i = 0
    while (current !== null) {
      callback(current.data, i)
      current = current.next
      i++
    }
  }

  /** for-of 支持，比 forEach 在某些场景下更顺手 */
  *[Symbol.iterator](): Iterator<T> {
    let current = this.#head
    while (current !== null) {
      yield current.data
      current = current.next
    }
  }
}
