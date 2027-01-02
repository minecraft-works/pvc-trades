Feature: Cart Management
  As a player planning a shopping trip
  I want to manage my shopping cart
  So that I can see what I need to bring and what I'll receive

  Background:
    Given the app is loaded with mock shop data

  @cart @totals
  Scenario: Show aggregated costs in cart
    Given I add a trade to the cart
    When I open the cart dialog
    Then I should see total costs showing "Diamond"

  @cart @totals
  Scenario: Show aggregated gains in cart
    Given I add a trade to the cart
    When I open the cart dialog
    Then I should see total gains showing "Emerald"

  @cart @quantity
  Scenario: Quantity affects totals
    Given I add a trade to the cart
    When I increase the quantity to 3
    And I open the cart dialog
    Then I should see total costs showing "3× Diamond"
    And I should see total gains showing "3× Emerald"

  # The cart is redrawn in place, so the focus stays on the control just used
  @cart @quantity @keyboard
  Scenario: Raising a quantity by keyboard keeps the focus on its plus button
    Given I add a trade to the cart
    When I open the cart dialog
    And I press Enter twice on the plus button of cart line 1
    Then cart line 1 should have the quantity 3
    And the plus button of cart line 1 has the focus

  @cart @button-state
  Scenario: Add button shows in-cart state
    When I click the add button for a trade
    Then the button should show "in-cart" styling
    And the button icon should change to a checkmark

  @cart @button-state
  Scenario: Button reverts when item removed
    Given I add a trade to the cart
    When I remove the trade from the cart
    Then the add button should show default styling

  @cart @button-state
  Scenario: Add button shows how many are in the cart
    When I click the add button for a trade
    And I click the add button for a trade
    Then the add button should show the quantity 2
    When I right-click the add button for a trade
    Then the add button should show the quantity 1
    When I right-click the add button for a trade
    Then the add button should show no quantity

  @cart @button-state
  Scenario: Right-clicking the add button takes one off the cart
    Given I add a trade to the cart
    And I click the add button for a trade
    When I right-click the add button for a trade
    Then the cart badge should show 1
    And the context menu should be closed
    When I right-click the add button for a trade
    Then the cart badge should be hidden
    And the add button should show default styling

  @cart @cleanup
  Scenario: Zero-quantity items removed on dialog close
    Given I add a trade to the cart
    And I open the cart dialog
    When I decrease the quantity to zero
    And I close the cart dialog
    Then the cart badge should be hidden
    And reopening the cart should show empty message
    And the clear cart button should be hidden

  @cart @clear
  Scenario: Clearing the cart asks for confirmation first
    Given I add a trade to the cart
    And I open the cart dialog
    When I click clear cart once
    Then the clear cart button should ask for confirmation
    And the cart badge should still show "1"

  @cart @persistence
  Scenario: Cart contents survive a page refresh
    Given I add a trade to the cart
    And I increase the quantity to 3
    When I refresh the page
    Then the cart badge should still show "3"
    When I open the cart dialog
    Then I should see total costs showing "3× Diamond"

  @cart @remove @undo
  Scenario: Removing a cart line can be undone
    Given I add the "Emerald", "Iron ingot" and "Blaze rod" trades to the cart
    And I open the cart dialog
    And I raise the quantity of cart line 2 to 3
    When I remove cart line 2
    Then the cart lines should be "1× Emerald", "2× Blaze rod"
    And a toast should say "Removed 16× Iron ingot (quantity 3)" with an Undo button
    When I click Undo in the toast
    Then the cart lines should be "1× Emerald", "16× Iron ingot", "2× Blaze rod"
    And cart line 2 should have the quantity 3

  # Removing a line needs the lazy cart-undo code (ADR-021): the line must not vanish without its Undo
  @cart @remove @error
  Scenario: A removal whose code can't be loaded is told, the line stays, and the next try removes it
    Given I add the "Emerald", "Iron ingot" and "Blaze rod" trades to the cart
    And the code of "the cart's removals" fails to load
    And I open the cart dialog
    When I remove cart line 2
    Then I should see the message "Couldn't load the cart. Check your connection and try again."
    And the cart lines should be "1× Emerald", "16× Iron ingot", "2× Blaze rod"
    When the connection is back
    And I remove cart line 2
    Then the cart lines should be "1× Emerald", "2× Blaze rod"
    And a toast should say "Removed 16× Iron ingot" with an Undo button

  @cart @remove @undo @touch
  Scenario: On a phone the cart's buttons are made for a finger: taps raise a quantity, and remove a line Undo brings back
    Given I add the "Emerald", "Iron ingot" and "Blaze rod" trades to the cart
    When I tap the cart button
    Then the buttons of cart line 2 should be at least 44 pixels tall
    When I tap the plus button of cart line 2 2 times
    Then cart line 2 should have the quantity 3
    When I tap the remove button of cart line 2
    Then the cart lines should be "1× Emerald", "2× Blaze rod"
    When I tap Undo in the toast
    Then the cart lines should be "1× Emerald", "16× Iron ingot", "2× Blaze rod"
    And cart line 2 should have the quantity 3

  @cart @clear @undo
  Scenario: Clearing the cart can be undone
    Given I add the "Emerald", "Iron ingot" and "Blaze rod" trades to the cart
    And I open the cart dialog
    When I clear the cart
    Then the cart badge should be hidden
    And a toast should say "Cleared the cart (3 trades)" with an Undo button
    When I click Undo in the toast
    Then the cart badge should show 3
    When I open the cart dialog
    Then the cart lines should be "1× Emerald", "16× Iron ingot", "2× Blaze rod"

  @cart @remove
  Scenario: The remove button leads the line, as on the watchlist, far from the quantity buttons
    Given I add a trade to the cart
    When I open the cart dialog
    Then the remove button should be labelled "Remove 1× Emerald from cart"
    And the remove button should lead the cart line, at least 16 pixels left of the minus button
    When I view the dialog on a phone 390 pixels wide
    Then the remove button should lead the cart line, at least 16 pixels left of the minus button

  @cart @enchantments
  Scenario: A cart line shows the item's enchantments
    Given I add the "Diamond sword" trade to the cart
    When I open the cart dialog
    Then the cart line should show the enchantments "Sharp V · Unb III"

  @cart @layout
  Scenario: The cart reads as a shopping list: what you buy on the left, the prices in one column, the totals under them
    Given I add the "Emerald", "Iron ingot" and "Blaze rod" trades to the cart
    When I open the cart dialog
    And I raise the quantity of cart line 2 to 3
    Then cart line 2 should buy "16× Iron ingot" for "1× Emerald"
    And the prices should line up in one column, right of what you buy
    And the totals should be under a rule, the items under what you buy and the costs under the prices
    When I view the dialog on a phone 390 pixels wide
    Then the price should be under what you buy
