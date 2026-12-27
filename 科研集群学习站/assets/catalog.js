'use strict'
;(() => {
  const books = window.HPC_READING
  const picks = window.HPC_BY_LESSON
  if (!Array.isArray(books) || !picks) return
  const byId = new Map(books.map(book => [book.id,book]))
  const node = (tag,text) => {
    const el = document.createElement(tag)
    if (text) el.textContent = text
    return el
  }
  function source(book) {
    const link = node('a',book.title+' ↗')
    const url = new URL(book.url)
    if (url.protocol !== 'https:' || url.username || url.password) throw Error('无效来源 '+book.id)
    link.href = url.href
    link.target = '_blank'
    link.rel = 'noreferrer noopener'
    const item = node('li')
    item.append(node('span',book.id),link,node('small',url.hostname))
    return item
  }
  window.HPC_REFERENCES = lesson => {
    const selected = (picks[lesson]||[]).map(id=>byId.get(id)).filter(Boolean)
    if (!selected.length) return
    const box = node('details')
    box.className = 'references'
    const list = node('ul')
    list.className = 'sourceList'
    for (const book of selected) list.append(source(book))
    const catalog = node('a','浏览全部 '+books.length+' 份资料 →')
    catalog.href = 'reading.html'
    box.append(node('summary','延伸阅读 · '+selected.length+' 份原文，需联网'),list,
      node('p','部分资料用于比较不同软件的实现。请按本课步骤操作，先核对本机版本。'),catalog)
    return box
  }

  const get = id => document.getElementById(id)
  const container = get('readingGroups')
  if (!container) return
  const query = get('readQuery'), topic = get('readTopic')
  const topics = [...new Set(books.map(b=>b.group))].sort()
  for (const name of topics) topic.add(new Option(name,name))
  const normalize = s => s.normalize('NFKC').toLowerCase()
  const lessons = new Map(books.map(b=>[b.id,[]]))
  for (const [lesson,ids] of Object.entries(picks)) {
    for (const id of ids) lessons.get(id)?.push(lesson)
  }
  const search = new Map(books.map(b => [b.id,normalize([b.id,b.title,b.group,new URL(b.url).hostname,
    ...lessons.get(b.id)].join(' '))]))
  function render() {
    const terms = normalize(query.value.trim()).split(/\s+/).filter(Boolean)
    const matches = books.filter(b=>(!topic.value || topic.value===b.group) &&
      terms.every(t=>search.get(b.id).includes(t)))
    const fragment = document.createDocumentFragment()
    for (const name of topics) {
      const group = matches.filter(b=>b.group===name)
      if (!group.length) continue
      const section = node('section'), list = node('ul')
      section.className = 'readingGroup'
      list.className = 'sourceList'
      for (const book of group) {
        const row = source(book)
        if (lessons.get(book.id).length) {
          const links = node('div')
          for (const lesson of lessons.get(book.id)) {
            const a = node('a',lesson.toUpperCase())
            a.href = 'index.html#'+lesson
            a.title = '回到 '+lesson.toUpperCase()+' 实训'
            links.append(a)
          }
          row.append(links)
        }
        list.append(row)
      }
      section.append(node('h2',name),list)
      fragment.append(section)
    }
    get('readCount').textContent = matches.length+' / '+books.length+' 份'
    if (!matches.length) fragment.append(node('p','没有匹配的资料。请更换关键词或重置筛选。'))
    container.replaceChildren(fragment)
  }
  query.addEventListener('input',render)
  topic.addEventListener('change',render)
  get('readClear').addEventListener('click',()=>{query.value='';topic.value='';render();query.focus()})
  render()
})()
