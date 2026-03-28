import ToggleTheme from './ToggleTheme';

function Nav() {
  return (
    <nav className="container">
      <ul>
        <li><strong>Singing Coach</strong></li>
      </ul>
      <ul>
        <li><ToggleTheme /></li>
      </ul>
    </nav>
  )
}

export default Nav;
