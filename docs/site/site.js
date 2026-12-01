const controls = document.querySelector('.directory-controls')
const search = controls.querySelector('input[type="search"]')
const filters = [...controls.querySelectorAll('[data-filter]')]
const groups = [...document.querySelectorAll('[data-group]')].map((section) => ({
  section,
  cards: [...section.querySelectorAll('[data-extension]')].map((element) => ({
    element,
    text: [...element.querySelectorAll('h4, p')]
      .map((node) => node.textContent)
      .join(' ')
      .toLowerCase(),
  })),
}))
const matchCount = controls.querySelector('[data-match-count]')
const empty = document.querySelector('.empty-message')
const reset = empty.querySelector('[data-reset]')
let category = 'all'

function filterDirectory() {
  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  let total = 0

  for (const { section, cards } of groups) {
    const matchesCategory = category === 'all' || category === section.dataset.group
    let visible = 0
    for (const { element, text } of cards) {
      const matches = matchesCategory && words.every((word) => text.includes(word))
      element.hidden = !matches
      if (matches) visible += 1
    }
    total += visible
    section.hidden = visible === 0
  }

  matchCount.textContent = `${total} ${total === 1 ? 'extension matches' : 'extensions match'}`
  empty.hidden = total !== 0
}

function selectCategory(value) {
  category = value
  for (const filter of filters) {
    filter.setAttribute('aria-pressed', String(filter.dataset.filter === category))
  }
  filterDirectory()
}

for (const filter of filters) {
  filter.addEventListener('click', () => selectCategory(filter.dataset.filter))
}
search.addEventListener('input', filterDirectory)
reset.addEventListener('click', () => {
  search.value = ''
  selectCategory('all')
  search.focus()
})

controls.hidden = false
