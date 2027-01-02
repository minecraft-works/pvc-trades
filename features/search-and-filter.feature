Feature: Search and Filter
  As a player looking for trades
  I want to search by item name
  So that I can quickly find the trades I need

  Background:
    Given the app is loaded with mock shop data

  @search @ui
  Scenario: Filter results by "want" item
    When I search for "emerald" in the want field
    Then only trades offering emerald should be displayed
    And the result count should decrease

  @search @ui
  Scenario: Filter results by "give" item
    When I search for "diamond" in the give field
    Then only trades accepting diamond should be displayed

  @search @ui
  Scenario: Combined filter with both fields
    Given I search for "emerald" in the want field
    When I search for "diamond" in the give field
    Then only trades offering emerald for diamond should be displayed

  @search @ui @error
  Scenario: No results shows message
    When I search for "nonexistent_item_xyz" in the want field
    Then I should see "No trades found" message

  @search @highlight
  Scenario: Search terms are highlighted in results
    When I search for "emerald" in the want field
    Then "emerald" should be highlighted in the result rows

  @search @sort
  Scenario: Click column header to sort
    When I click the "result-amt" column header
    Then results should be sorted by result amount descending
    When I click the "result-amt" column header again
    Then results should be sorted by result amount ascending

  @search @sort
  Scenario: The first click on the Deal header reverses the default sort, the next one stops it
    Then the "dev" column header should show "↑Deal"
    When I click the "dev" column header
    Then the "dev" column header should show "↓Deal"
    When I click the "dev" column header again
    Then the "dev" column header should show "Deal"

  @search @ui
  Scenario: Swap search terms
    Given I search for "emerald" in the want field
    And I search for "diamond" in the give field
    When I click the swap search button
    Then the want field should contain "diamond"
    And the give field should contain "emerald"

  # ============================================================================
  # Clear Search Buttons
  # ============================================================================

  @search @clear-button
  Scenario: Clear button is hidden when want field is empty
    Then the want field clear button should not be visible

  @search @clear-button
  Scenario: Clear button appears when typing in want field
    When I search for "emerald" in the want field
    Then the want field clear button should be visible

  @search @clear-button
  Scenario: Clear button appears when typing in give field
    When I search for "diamond" in the give field
    Then the give field clear button should be visible

  @search @clear-button
  Scenario: Clicking clear button on want field clears text and re-searches
    Given I search for "emerald" in the want field
    When I click the want field clear button
    Then the want field should contain ""
    And the want field clear button should not be visible

  @search @clear-button
  Scenario: Clicking clear button on give field clears text and re-searches
    Given I search for "diamond" in the give field
    When I click the give field clear button
    Then the give field should contain ""
    And the give field clear button should not be visible

  @search @clear-button
  Scenario: Swap updates clear button visibility
    Given I search for "emerald" in the want field
    When I click the swap search button
    Then the want field clear button should not be visible
    And the give field clear button should be visible

  # ============================================================================
  # Keyboard probing
  # ============================================================================

  @search @keyboard
  Scenario: Tab from the want field goes straight to the give field
    Given I search for "emerald" in the want field
    When I press "Tab"
    Then the give field should be focused

  @search @keyboard
  Scenario: Escape closes the suggestions, then clears the want field
    Given I search for "emerald" in the want field
    And the want field's suggestions should be open
    When I press "Escape"
    Then the want field should contain "emerald"
    When I press "Escape"
    Then the want field should contain ""
    And the want field clear button should not be visible
    And the want field should be focused
    And trades other than "emerald" should be displayed

  @search @keyboard
  Scenario: Escape closes the suggestions, then clears the give field
    Given I search for "diamond" in the give field
    And the give field's suggestions should be open
    When I press "Escape"
    Then the give field should contain "diamond"
    When I press "Escape"
    Then the give field should contain ""
    And the give field should be focused

  @search @keyboard
  Scenario: Arrow down browses results and Escape returns to the search
    Given I search for "emerald" in the want field
    When I press "ArrowDown"
    Then the first trade row should be focused
    When I press "Escape"
    Then the want field should be focused
    And the want field should contain "emerald"

  @search @keyboard
  Scenario: The results are one tab stop, and End and Home jump to the last and the first result
    Given I search for "emerald" in the want field
    And I press "ArrowDown"
    Then the first trade row should be focused
    And only the focused trade row should be in the tab order
    When I press "End"
    Then the last trade row should be focused
    When I press "Home"
    Then the first trade row should be focused

  @search @keyboard
  Scenario: Slash focuses the search from anywhere
    Given I search for "emerald" in the want field
    And I press "ArrowDown"
    When I press "/"
    Then the want field should be focused

  # ============================================================================
  # Touch
  # ============================================================================

  # The help tells a phone "Sort: Tap a header"; ✕ is the only way to empty a field without a keyboard's Esc
  @search @touch
  Scenario: On a phone a tap on ✕ empties the search, and a tap on a header sorts
    Given the screen is a phone's, 390 pixels wide
    When I search for "emerald" in the want field
    And I tap the bar under the menu
    Then only trades offering emerald should be displayed
    When I tap the want field clear button
    Then the want field should contain ""
    And trades other than "emerald" should be displayed
    When I tap the "result-amt" column header
    Then results should be sorted by result amount descending
    And the "result-amt" column header should show "↓#"
