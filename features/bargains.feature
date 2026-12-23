Feature: Bargains
  As a trader with money to spend
  I want the expensive items and currencies that sell far below what other owners ask
  So that I find the few deals that make a real difference

  # The Opportunities dialog's first tab (ADR-059): only items worth 2 diamonds
  # or more, or currencies, at least 15 % below the other owners' median and
  # saving at least 5 diamonds a trade

  @bargains
  Scenario: The Opportunities dialog opens on the bargains, and one goes into the cart
    Given the app is loaded with an elytra far below what other owners ask
    When I open the Opportunities dialog
    Then the Bargains tab should be selected
    And I should see 1 bargain
    And the bargain's first line should read "Saves 10 Diamond −50% + Cart"
    And the bargain should read "10 Diamond → 1 Elytra at Sky Shop"
    And the bargain should say "Usually 20 Diamond at 3 other owners · 3 in stock"
    When I add the bargain to the cart
    Then the cart badge should show 1
    And the bargain should say it is in the cart

  @bargains @map
  Scenario: A bargain's shop shows on the map
    Given the app is loaded with an elytra far below what other owners ask
    When I open the Opportunities dialog
    And I show the bargain's shop on the map
    Then the shop map should show "Sky Shop by Ann"

  @bargains @error
  Scenario: Say so when nothing sells far below the usual price
    Given the app is loaded with elytras all at the usual price
    When I open the Opportunities dialog
    Then I should see 0 bargains
    And the Bargains tab should say "No bargains right now. Check back after the next shop update."

  @bargains @keyboard
  Scenario: The Bargains tab and its cart button work by keyboard
    Given the app is loaded with an elytra far below what other owners ask
    When I open the Opportunities dialog with the keyboard
    Then the Bargains tab should be selected
    When I press Enter on the bargain's cart button
    Then the cart badge should show 1
    # Its "✓ In cart" keeps the focus, and does nothing more
    And the bargain's cart button should have the focus
    When I press "Enter"
    Then the cart badge should show 1

  @bargains @touch
  Scenario: On a touch screen a tap adds a bargain, its button a full touch target
    Given the app is loaded with an elytra far below what other owners ask
    When I tap the Opportunities button
    Then the bargain's cart button should be at least 44 pixels tall
    When I tap the bargain's cart button
    Then the cart badge should show 1
