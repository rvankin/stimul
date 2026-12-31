const languageMenu = document.querySelector('.language-menu')
const languageSummary = languageMenu.querySelector('summary')

function closeLanguageMenuOutside(event) {
  if (!languageMenu.contains(event.target)) languageMenu.open = false
}

document.addEventListener('click', closeLanguageMenuOutside)
document.addEventListener('focusin', closeLanguageMenuOutside)
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && languageMenu.open) {
    event.preventDefault()
    languageMenu.open = false
    languageSummary.focus({ preventScroll: true })
  }
})
window.addEventListener('pageshow', () => {
  languageMenu.open = false
})
