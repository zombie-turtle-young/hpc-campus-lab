'use strict'
;(() => {
  const get = id => document.getElementById(id)
  const lessons = window.HPC_LESSONS
  if (!Array.isArray(lessons) || lessons.length !== 70) {
    get('lesson').textContent = '课程数据未完整加载。请保留 index.html 与 assets 目录的相对位置，重新打开本页。'
    return
  }

  const topics = {d:'Linux 与 Slurm', a:'账号与计费', m:'监控告警', s:'科研存储', g:'GPU 与 AI'}
  const guideSections = [
    ['start','启动平台与三种角色','d01 d02 a01 m01 g01'],
    ['account','账号开通与两级审批','a02 a04'],
    ['access','加速权限与课题组额度','d16 a07 s06 g06'],
    ['cpu','提交 CPU 作业与查看日志','d11 d12 d13 d14 d15 d22 a06 m05'],
    ['gpu','多课题组轮流使用一张卡','d26 d27 g02 g03 g04 g07'],
    ['storage','合成数据的备份与恢复','d05 d06 d21 d23 d24 d25 s01 s03 s04 s05 s07 s08'],
    ['billing','按 UTC 月份对账与导出','d18 d19 d28 a08 a09 a10 g09'],
    ['denied','验证拒绝并恢复原状','d04 d29 a03 a05 a11 m07 s02 g05'],
    ['monitor','节点、服务与告警巡检','d03 d07 d08 d09 d17 m02 m03 m04 m06 m08 s09 g08'],
    ['handover','交接值班记录','d10 d20 d30 m09 s10 g10']
  ]
  const guides = new Map()
  for (const [section,title,ids] of guideSections) {
    for (const id of ids.split(' ')) guides.set(id,{section,title})
  }
  const byId = new Map(lessons.map(item => [item.id,item]))
  const groups = Object.fromEntries(Object.keys(topics).map(k => [k,lessons.filter(l => l.id[0]===k)]))
  const key = 'hpc-lab-open-lessons-v1'
  const normalize = value => value.normalize('NFKC').toLowerCase()
  function searchable(value) {
    return value && typeof value==='object' ? Object.values(value).map(searchable).join(' ') : value || ''
  }
  const searchText = new Map(lessons.map(l => [l.id,normalize(topics[l.id[0]]+' '+searchable(l))]))
  const compact = matchMedia('(max-width:790px)')
  let current = lessons[0], done = new Set(), timer
  const unavailable = () => {get('saveState').textContent='此浏览器未保存本地进度，关闭页面后将重置'}
  try {
    const saved = JSON.parse(localStorage.getItem(key)||'{}')
    done = new Set((saved.done||[]).filter(id => byId.has(id)))
    current = byId.get(saved.last)||current
  } catch { unavailable() }
  function save() {
    try { localStorage.setItem(key,JSON.stringify({last:current.id,done:[...done]})) }
    catch { unavailable() }
  }
  function el(tag,cls='',text='') {
    const node = document.createElement(tag)
    if (cls) node.className=cls
    if (text) node.textContent=text
    return node
  }
  function button(title,cls,handler) {
    const b=el('button',cls,title)
    b.type='button'
    b.addEventListener('click',handler)
    return b
  }
  function notify(message) {
    clearTimeout(timer)
    get('notice').textContent=message
    get('notice').hidden=false
    timer=setTimeout(() => { get('notice').hidden=true },2600)
  }
  function block(label, content, cls) {
    const div=el('div',cls)
    div.append(el('b','',label+'　'),content)
    return div
  }
  function codeBlock(code, label='Bash · Shell.cmd') {
    const wrap=el('div','codeBlock'),bar=el('div','codeBar'),pre=el('pre')
    pre.append(el('code','',code))
    const copy=button('复制命令','copy',async () => {
      let ok=false
      try { await navigator.clipboard.writeText(code); ok=true }
      catch {
        const range=document.createRange(), sel=window.getSelection()
        range.selectNodeContents(pre)
        sel.removeAllRanges()
        sel.addRange(range)
        try { ok=document.execCommand('copy') } catch {}
        if (ok) sel.removeAllRanges()
      }
      if (!ok) return notify('已选中命令，请按 Ctrl + C 手动复制')
      copy.textContent='已复制'
      notify('已复制，请到 Shell.cmd 核对后执行')
      setTimeout(() => { copy.textContent='复制命令' },1800)
    })
    bar.append(el('span','',label),copy)
    wrap.append(bar,pre)
    return wrap
  }
  function fold(open) {
    get('listBody').hidden=!open
    get('fold').textContent=open?'收起目录':'展开目录'
    get('fold').setAttribute('aria-expanded',String(open))
  }
  function scrollItem(link, parent, axis) {
    const r=link.getBoundingClientRect(), bounds=parent.getBoundingClientRect()
    if (axis==='x') {
      if (r.left<bounds.left || r.right>bounds.right) parent.scrollLeft+=r.left-bounds.left-10
    } else if (r.top<bounds.top || r.bottom>bounds.bottom) parent.scrollTop+=r.top-bounds.top-40
  }
  function resetSearch() {
    get('search').value=''
    get('todo').checked=false
  }
  function listLessons(reveal=false) {
    const list=get('list'), track=current.id[0]
    const terms=normalize(get('search').value.trim()).split(/\s+/).filter(Boolean)
    let visible=terms.length?lessons:groups[track]
    if (get('todo').checked) visible=visible.filter(l => !done.has(l.id))
    visible=visible.filter(l => terms.every(t => searchText.get(l.id).includes(t)))
    get('listTitle').textContent=terms.length?'全部搜索结果':topics[track]
    get('found').textContent=visible.length+' 节'
    list.replaceChildren()
    if (!visible.length) {
      list.append(el('p','',terms.length?'没有匹配课程，换个关键词试试。':'这个方向的课程均已完成。'),
        button('显示当前方向的全部课程','light',() => {resetSearch();listLessons(true)}))
      return
    }
    for (const item of visible) {
      const link=el('a')
      link.href='#'+item.id
      if (item===current) link.setAttribute('aria-current','page')
      link.append(el('b','',item.id.toUpperCase()),el('span','',item.title))
      if (done.has(item.id)) {
        const mark=el('i','','✓')
        mark.setAttribute('aria-label','已完成')
        link.append(mark)
      }
      link.addEventListener('click',e => {
        if (item===current&&!e.ctrlKey&&!e.metaKey) {
          e.preventDefault()
          fold(!compact.matches)
          get('lesson').scrollIntoView()
          get('lesson').focus({preventScroll:true})
        }
      })
      list.append(link)
    }
    const active=list.querySelector('[aria-current]')
    if (reveal&&active) scrollItem(active,list,'y')
  }
  function updateProgress() {
    get('progress').value=done.size
    get('progressText').textContent='已完成 '+done.size+' / '+lessons.length
    const tracks=get('tracks')
    tracks.replaceChildren()
    for (const [k,title] of Object.entries(topics)) {
      const link=el('a','',title)
      link.href='#'+groups[k][0].id
      link.append(el('span','',groups[k].filter(l => done.has(l.id)).length+' / '+groups[k].length))
      if (k===current.id[0]) link.setAttribute('aria-current','true')
      link.addEventListener('click',e => {
        if (e.ctrlKey || e.metaKey) return
        resetSearch()
        if (k===current.id[0]) {
          e.preventDefault()
          fold(true)
          listLessons(true)
          get('library').scrollIntoView({block:'nearest'})
        }
      })
      tracks.append(link)
    }
    scrollItem(tracks.querySelector('[aria-current]'),tracks,'x')
  }
  function lessonLink(item, text) {
    if (!item) return el('span')
    const a=el('a','',text)
    a.href='#'+item.id
    a.title=item.title
    a.addEventListener('click',resetSearch)
    return a
  }
  function showLesson(item) {
    const k=item.id[0], index=lessons.indexOf(item)
    const article=get('lesson'), head=el('div','lessonHead')
    article.replaceChildren()
    head.append(el('span','',topics[k]+'　/　'+item.id.toUpperCase()),
      el('span','',item.steps.length+' 个步骤　·　'+item.faults.length+' 个排查示例'))
    article.append(head,el('h2','',item.title),el('p','goal',item.goal))
    const guide=guides.get(item.id)
    if (guide) {
      const jump=el('a','guideJump','平台手册 · '+guide.title+' ↗')
      jump.href='实验环境/platform/guide.html#'+guide.section
      jump.target='_blank'
      jump.rel='noopener'
      article.append(jump)
    }
    article.append(el('p','explain',item.explain),block('操作范围',item.boundary,'boundary'))
    if (item.note) article.append(el('p','note',item.note))
    const references=window.HPC_REFERENCES?.(item.id)
    if (references) article.append(references)
    if (item.id==='g04') {
      const link=el('a','primary','打开本机 Open WebUI ↗')
      link.href='http://127.0.0.1:18744/'
      link.target='_blank'
      link.rel='noopener'
      article.append(link)
    }
    for (const [n,step] of item.steps.entries()) {
      const section=el('section','step'), h=el('h3')
      h.append(el('span','',String(n+1).padStart(2,'0')),step.title)
      section.append(h,el('p','',step.why),codeBlock(step.code),block('预期结果',step.expect,'expected'))
      article.append(section)
    }
    const review=el('section','review')
    review.append(el('h3','','故障排查'))
    for (const fault of item.faults) {
      const d=el('details')
      d.append(el('summary','',fault.symptom),codeBlock(fault.check,'Bash · 排查命令'),el('p','',fault.fix))
      review.append(d)
    }
    review.append(block('验收与交付',item.deliverable,'deliver'))
    const redo=el('details')
    redo.append(el('summary','','可选操作 · 从头重跑本课脚本'),
      el('p','','lab-verify 会重新执行整课，可能产生新作业、文件、计费记录或临时权限变更。确认本课前置步骤、操作范围与回退方法后再执行。需要手动完成的浏览器操作仍要单独核验。'),
      codeBlock('lab-verify '+item.id,'Bash · 重新执行'),
      el('p','','日志保存在 ~/hpc-labs/reports/'+item.id+'.log。失败时先核对第一个报错和现场状态。'))
    review.append(redo)
    const markRow=el('div','markRow')
    const mark=button('','primary',() => {
      if (done.has(item.id)) done.delete(item.id)
      else done.add(item.id)
      save()
      setMark()
      updateProgress()
      listLessons()
      notify(done.has(item.id)?'已标记完成':'已取消完成标记')
    })
    function setMark() {
      mark.textContent=done.has(item.id)?'✓ 已完成，点击撤销':'标记本课完成'
      mark.setAttribute('aria-pressed',String(done.has(item.id)))
    }
    setMark()
    markRow.append(el('small','','请自行核对终端输出。此页不读取你的作业或日志。'),mark)
    const bottom=el('nav','bottomNav')
    bottom.setAttribute('aria-label','前后课程')
    const prev=lessons[index-1], next=lessons[index+1]
    bottom.append(lessonLink(prev,'← 上一课 '+(prev?.id.toUpperCase()||'')),
      lessonLink(next||lessons[0],next?'下一课 '+next.id.toUpperCase()+' →':'返回第一课 →'))
    article.append(review,markRow,bottom)
    document.title=item.id.toUpperCase()+' '+item.title+' · HPC-Lab'
  }
  function render(scroll) {
    current=byId.get(location.hash.slice(1).toLowerCase())||current
    save()
    fold(!compact.matches)
    showLesson(current)
    updateProgress()
    listLessons(true)
    if (scroll) {
      get('tracks').scrollIntoView()
      get('lesson').focus({preventScroll:true})
    }
  }
  get('start').addEventListener('click',() => get('help').showModal())
  get('fold').addEventListener('click',() => { fold(get('listBody').hidden); listLessons(true) })
  get('search').addEventListener('input',() => { get('list').scrollTop=0; listLessons() })
  get('todo').addEventListener('change',() => listLessons())
  compact.addEventListener('change',() => fold(!compact.matches))
  window.addEventListener('hashchange',() => {
    if (byId.has(location.hash.slice(1).toLowerCase())) render(true)
  })
  render(false)
})()
