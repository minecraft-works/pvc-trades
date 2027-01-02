Feature: Watchlist
  As a player shopping for items
  I want to watch items I'm interested in buying
  So that I can quickly find them and be told when their price drops

  Background:
    Given the app is loaded with mock shop data

  # ============================================================================
  # Watching from Trade Rows (the Star Toggles at Once)
  # ============================================================================

  @favorites @add
  Scenario: Clicking the star of an item watches it at once
    When I click the star on a trade row for a new item
    Then the star should be filled
    And I should not see the favorites dialog
    And the item should be in my favorites
    And the item should have price drop alerts on
    And the favorites badge should show 1

  @favorites @remove
  Scenario: Clicking the star of a watched item stops watching it
    Given I have "Diamond" in my favorites
    When I click the filled star on a "Diamond" trade row
    Then the item should not be in my favorites
    And all trade rows should show hollow stars
    And the favorites badge should be hidden

  @favorites @add @keyboard
  Scenario: Watching from the keyboard keeps the focus on the star
    When I press Enter on the star of a trade row for a new item
    Then the star should be filled
    And the focused star should be filled

  @favorites @add @autocomplete @keyboard
  Scenario: Typing in the add row suggests item names
    When I open the favorites dialog
    And I type "bla" in the add input
    Then the add input should suggest "Blaze rod"
    When I press "ArrowDown" in the add input
    And I press "Enter" in the add input
    Then the add input should contain "Blaze rod"
    When I press "Enter" in the add input
    Then "Blaze rod" should be in my favorites

  @favorites @add @autocomplete @keyboard
  Scenario: Escape closes the suggestions but not the dialog
    When I open the favorites dialog
    And I type "bla" in the add input
    And the add input should suggest "Blaze rod"
    And I press "Escape" in the add input
    Then the add input should suggest nothing
    And I should see the favorites dialog

  # ============================================================================
  # Editing Favorites via Edit Button
  # ============================================================================

  @favorites @edit
  Scenario: Edit button enters inline edit mode
    Given I have "Diamond" in my favorites
    When I open the favorites dialog
    And I click the edit button for the item
    Then the item row should be in edit mode
    And the save button should be visible
    And the edit button should be hidden

  @favorites @edit
  Scenario: Cancel edit mode reverts changes
    Given I have "Elytra" in my favorites
    When I open the favorites dialog
    And I click the edit button for the item
    And I type "Mending Book" in the edit input
    And I close the favorites dialog
    Then "Elytra" should be in my favorites
    And "Mending Book" should not be in my favorites

  @favorites @edit
  Scenario: Rename an item inline, keeping its alert setting
    Given I have "Elytra" in my favorites with price drop alerts off
    When I open the favorites dialog
    And I click the edit button for the item
    And I type "Mending Book" in the edit input
    And I click the save button in the row
    Then "Mending Book" should be in my favorites
    And "Elytra" should not be in my favorites
    And "Mending Book" should have price drop alerts off

  @favorites @edit @keyboard
  Scenario: Rename with the keyboard: Enter saves, Esc keeps the name and the dialog
    Given I have "Elytra" in my favorites
    When I open the favorites dialog
    And I click the edit button for the item
    Then the edit input should have the focus
    When I type "Mending Book" in the edit input
    And I press "Escape" in the edit input
    Then I should see the favorites dialog
    And "Elytra" should be in my favorites
    And the edit button should have the focus
    When I press "Enter"
    And I type "Mending Book" in the edit input
    And I press "Enter" in the edit input
    Then "Mending Book" should be in my favorites
    And "Elytra" should not be in my favorites
    And the edit button should have the focus

  @favorites @add @edit
  Scenario: What the add row and a rename hold stays while the list changes
    Given I have "Elytra" in my favorites
    And I have "Netherite Ingot" in my favorites
    When I open the favorites dialog
    And I type "Diamond" in the add input
    And I click the edit button for the item
    And I type "Mending Book" in the edit input
    And I turn the alert of another item on or off
    Then the add input should contain "Diamond"
    And the edit input should contain "Mending Book"
    When I click the save button in the add row
    Then the edit input should contain "Mending Book"
    When I type "Gold" in the add input
    And I stop watching another item
    Then the add input should contain "Gold"
    And the edit input should contain "Mending Book"
    When I press "Enter" in the edit input
    Then "Mending Book" should be in my favorites

  # ============================================================================
  # Removing Favorites
  # ============================================================================

  @favorites @remove
  Scenario: Remove favorite from dialog
    Given I have "Iron Ingot" in my favorites
    When I open the favorites dialog
    And I click the delete button for the item
    Then the item should not be in my favorites
    And the star should be hollow

  @favorites @remove
  Scenario: Delete button is always visible in normal mode
    Given I have "Diamond" in my favorites
    When I open the favorites dialog
    Then the delete button should be visible
    And the edit button should be visible

  # ============================================================================
  # Favorites Dialog
  # ============================================================================

  @favorites @dialog
  Scenario: Open the watchlist from its button next to the cart
    When I click the watchlist button in the menu
    Then I should see the favorites dialog

  # Its code loads on demand, first after the data load (ADR-021): a click must not go unanswered
  @favorites @dialog @error
  Scenario: A watchlist whose code fails to load is told, and opens on the next try
    Given the code of "the watchlist" fails to load
    And I refresh the page
    When I click the watchlist button in the menu
    Then I should see the message "Couldn't load the watchlist. Check your connection and try again."
    And I should not see the favorites dialog
    When the connection is back
    And I click the watchlist button in the menu
    Then I should see the favorites dialog

  @favorites @add @remove @touch
  Scenario: On a phone a tap on a row's star watches the item, and the watchlist's buttons are made for a finger
    When I tap the star on a "Blaze rod" trade row
    Then all "Blaze rod" trade rows should show filled stars
    And "Blaze rod" should be in my favorites
    When I tap the watchlist button
    Then the watchlist buttons of "Blaze rod" should be at least 44 pixels tall
    When I tap Stop watching "Blaze rod"
    Then "Blaze rod" should not be in my favorites
    And the favorites badge should be hidden

  @favorites @dialog
  Scenario: Empty favorites shows helpful message
    Given I have no favorites
    When I open the favorites dialog
    Then I should see text "No items in watchlist" in the dialog
    And I should see a hint to click star on trades

  @favorites @dialog
  Scenario: Favorites dialog shows all watched items
    Given I have "Iron Ingot" in my favorites
    And I have "Blaze rod" in my favorites
    When I open the favorites dialog
    Then I should see "Iron Ingot" in the favorites list
    And I should see "Blaze rod" in the favorites list

  # ============================================================================
  # Adding New Items via Dialog Inline Form
  # ============================================================================

  @favorites @add-new
  Scenario: Add row is always visible at bottom of list
    Given I have "Diamond" in my favorites
    When I open the favorites dialog
    Then I should see the add row at the bottom
    And the add row should have an input field

  @favorites @add-new
  Scenario: Add new item from dialog
    When I open the favorites dialog
    And I type "Mending Book" in the add input
    And I click the save button in the add row
    Then "Mending Book" should be in my favorites
    And the add input should be cleared

  # ============================================================================
  # Filtering by Favorites
  # ============================================================================

  @favorites @filter
  Scenario: Filter to show only favorited items
    Given I have "Iron Ingot" in my favorites
    When I click the favorites filter button
    Then I should only see trades for favorited items
    And the favorites button should show active state

  @favorites @filter
  Scenario: Toggle favorites filter off
    Given I have "Iron Ingot" in my favorites
    And the favorites filter is active
    When I click the favorites filter button
    Then I should see all trades
    And the favorites button should show inactive state

  # ============================================================================
  # Visual Indicators
  # ============================================================================

  @favorites @visual
  Scenario: Favorited items show filled star
    Given I have "Iron Ingot" in my favorites
    Then all "Iron Ingot" trade rows should show filled stars

  @favorites @visual
  Scenario: Non-favorited items show hollow star
    Given I have no favorites
    Then all trade rows should show hollow stars

  # ============================================================================
  # Badge Count (Number of Watched Items)
  # ============================================================================

  @favorites @badge
  Scenario: Badge counts the watched items
    Given I have "Elytra" in my favorites
    And I have "Blaze rod" in my favorites
    Then the favorites badge should show 2

  @favorites @badge
  Scenario: Badge hidden without watched items
    Given I have no favorites
    Then the favorites badge should be hidden

  # ============================================================================
  # Persistence
  # ============================================================================

  @favorites @persistence
  Scenario: Favorites persist across page refresh
    Given I have "Iron Ingot" in my favorites
    When I refresh the page
    Then I should still have "Iron Ingot" in my favorites
    And "Iron Ingot" trade rows should show filled stars
