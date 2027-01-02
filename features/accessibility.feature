@accessibility
Feature: Accessibility compliance
  The app should meet WCAG 2.1 AA standards to ensure usability for all users.

  Background:
    Given the app is loaded with mock shop data

  @a11y @main-page
  Scenario: Main page has no critical accessibility violations
    Then the page should have no accessibility violations

  @a11y @cart-dialog
  Scenario: Cart dialog has no critical accessibility violations
    Given I add a trade to the cart
    When I open the cart dialog
    Then the page should have no accessibility violations

  @a11y @favorites-dialog
  Scenario: Favorites dialog has no critical accessibility violations
    When I open the favorites dialog
    Then the page should have no accessibility violations

  @a11y @trade-details
  Scenario: Trade details popover has no critical accessibility violations
    When I click on the result name of a trade
    Then the page should have no accessibility violations

  # A phone lays the page out for a finger (ADR-062): its own controls, and WCAG 2.2's target sizes
  @a11y @touch
  Scenario: On a phone the page and the cart opened with a tap have no accessibility violations, target sizes included
    Given I add a trade to the cart
    And the screen is a phone's, 390 pixels wide
    Then the page should have no accessibility violations, target sizes included
    When I tap the cart button
    Then the page should have no accessibility violations, target sizes included

  # WCAG 2.4.7: whatever the Tab key reaches shows where the focus is
  @a11y @keyboard
  Scenario: Every stop of the Tab key on the way to the trades is in sight and shows a focus ring
    When I press Tab from the Buying field until a trade row has the focus
    Then every control the focus stopped on should have been in sight and shown a focus ring
    And the focus should have stopped on "searchGive", "open-help" and "open-cart" on the way

  # The first load failing is what the visitor sees instead of the trades: it must be announced and usable
  @a11y @error
  Scenario: Shop data that can't be loaded is announced, and the page stays accessible
    Given the shop data can't be loaded
    When I reload the page
    Then the page should announce "Couldn't load shop data" with a Retry button
    And the page should have no accessibility violations
