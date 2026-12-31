const tabs = document.querySelector('.tabs')
const buttons = [...tabs.querySelectorAll('button[data-step]')]
const samples = [...document.querySelectorAll('.sample[data-step]')]
const language = document.querySelector('.language')
const languagePath = language.getAttribute('href')

function selectStep(step, updateUrl = false) {
  const selected = buttons.find(button => button.dataset.step === step) ?? buttons[0]
  for (const button of buttons) {
    button.setAttribute('aria-pressed', String(button === selected))
  }
  for (const sample of samples) {
    sample.hidden = sample.dataset.step !== selected.dataset.step
  }

  const query = selected.dataset.step === 'program' ? '' : '?step=' + selected.dataset.step
  language.href = languagePath + query + (query ? '#how' : '#home')
  if (updateUrl) {
    const url = new URL(location.href)
    if (query) {
      url.searchParams.set('step', selected.dataset.step)
    } else {
      url.searchParams.delete('step')
    }
    url.hash = 'how'
    history.replaceState(null, '', url)
  }
}

for (const button of buttons) {
  button.addEventListener('click', () => selectStep(button.dataset.step, true))
}

function syncStepFromUrl() {
  selectStep(new URLSearchParams(location.search).get('step'))
}

window.addEventListener('popstate', syncStepFromUrl)
syncStepFromUrl()
tabs.hidden = false

const dialog = document.querySelector('dialog')
if (typeof dialog.showModal === 'function') {
  const full = dialog.querySelector('img')
  const title = dialog.querySelector('#shotname')

  for (const link of document.querySelectorAll('.devices a')) {
    link.addEventListener('click', event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return

      const image = link.querySelector('img')
      title.textContent = link.classList.contains('iphone') ? 'iPhone' : 'Apple Watch'
      full.src = link.href
      full.alt = image.alt
      try {
        link.focus({ preventScroll: true })
        dialog.showModal()
      } catch {
        return
      }
      event.preventDefault()
    })
  }
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close()
  })
}
