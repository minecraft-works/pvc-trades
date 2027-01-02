Feature: Trade Details Popover
  As a user viewing trades
  I want to see complete item details including lore and enchantments
  So that I can make informed trading decisions

  Background:
    Given the app is loaded with mock shop data

  @trade-details @click
  Scenario: Click on result name opens item details
    When I click on the result name of a trade
    Then the trade details dialog should be visible
    And the dialog title should be "Item Details" with "What you get"
    And I should see the result item name

  @trade-details @click
  Scenario: Click on cost name opens item details
    When I click on the cost name of a trade
    Then the trade details dialog should be visible
    And the dialog title should be "Item Details" with "What you pay"
    And I should see the cost item name

  @trade-details @shulker
  Scenario: A shulker box lists its contents once, each linked to the wiki
    When I open the details of the shulker box trade
    Then the details should say it contains "128× Diamond, 64× Emerald"
    And each content should link to its Minecraft Wiki page
    And the details should not repeat the contents as lore lines

  @trade-details @close
  Scenario: Close button closes the trade details dialog
    When I click on the result name of a trade
    And I click the close button on trade details
    Then the trade details dialog should be hidden

  @trade-details @close
  Scenario: Clicking outside closes the trade details dialog
    When I click on the result name of a trade
    And I click outside the trade details dialog
    Then the trade details dialog should be hidden

  @trade-details @map
  Scenario: Click on distance cell opens map instead of details
    When I click on the distance cell of an overworld shop
    Then the map dialog should be visible
    And the trade details dialog should be hidden

  @trade-details @error
  Scenario: Item details whose code fails to load are told, and open on the next try
    Given the code of "the item details" fails to load
    When I reload the page
    And I click the View details button of the "Diamond Sword" trade
    Then the status line should say "Couldn't load the item details. Check your connection and try again."
    And the trade details dialog should be hidden
    When the connection is back
    And I click the View details button of the "Diamond Sword" trade
    Then the trade details dialog should be visible
    And the details should list the enchantments "Sharpness V" and "Unbreaking III"

  @trade-details @touch
  Scenario: On a touch screen the details open with a tap, and close with a tap on a finger-sized ✕
    When I tap the View details button of the shulker box trade
    Then the details should say it contains "128× Diamond, 64× Emerald"
    And the close button of the item details should be at least 44 pixels tall
    When I tap the close button of the item details
    Then the trade details dialog should be hidden

  @trade-details @keyboard
  Scenario: The details open from a row with the keyboard, and Escape gives the focus back
    When I search for "sword" in the want field
    And the want field's suggestions should be open
    And I press "Escape"
    And I press "ArrowDown"
    Then the first trade row should be focused
    When I tab to the View details button of the focused trade
    And I press "Enter"
    Then the trade details dialog should be visible
    And the details should list the enchantments "Sharpness V" and "Unbreaking III"
    When I press "Escape"
    Then the trade details dialog should be hidden
    And the View details button of the "Diamond Sword" trade should have the focus
