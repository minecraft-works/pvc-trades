Feature: Help and legend
  As a new player
  I want a short explanation of the table's symbols, the search and the keys
  So that I can read the deals at a glance, without reading paragraphs

  Background:
    Given the app is loaded with mock shop data

  @help
  Scenario: The help opens on the table, with its symbols drawn as in the rows
    When I open the help
    Then the help dialog should have the heading "Help"
    And the help should have the tabs "Table, Search, Keys"
    And the "Table" help tab should be selected
    And the help should explain "≈−40%" with "Estimate"
    And the help should explain "Chest full" with a struck-through row
    And the help's deal samples should have the colours of good and bad deals
    And the help should tell more about "Estimate" in a tooltip
    And the help's "Clicks" section should read "Shop on the map: Click, Row menu: Right-click, Select rows: Ctrl-click, Select a range: Shift-click, Sort: Click a header"

  @help
  Scenario: On a desktop a row is drawn as in the table, each caption pointing at its cell
    When I open the help
    Then the help's "A row" should be one row under the headers "# Item, # Cost, Deal, Stock, Dist"
    And each caption of the help's row should sit under its own cell, with a line up to it

  @help
  Scenario: The other tabs explain the search and the keys
    When I open the help
    And I open the "Search" help tab
    Then the help should explain "sword -netherite" with "Swords, no netherite"
    And the help should explain "within" with "Near you"
    And the help should explain "glass" with "Buy in bulk"
    And the help should explain "diamond" with "Sell in bulk"
    And the help should draw the "Exchange rates" button's icon for "Rates"
    And the help should draw the "Opportunities: bargains and flips" button's icon for "Opportunities"
    And every button of the header should be in the help's "Buttons", drawn with its icon
    When I open the "Keys" help tab
    Then the help should explain "Ctrl+Shift+X" with "Swap Buying, Paying"
    And the help should explain "Shift+F10" with "Row menu"

  @help @keyboard
  Scenario: The arrow keys move between the tabs, and the help opens again on the last one
    When I open the help from the keyboard
    # Back from the body: the ✕, then the tabs, in the header's order
    And I press "Shift+Tab"
    And I press "Shift+Tab"
    Then the "Table" help tab should be focused
    When I press "ArrowRight"
    Then the "Search" help tab should be selected
    And the "Search" help tab should be focused
    When I press "ArrowLeft"
    And I press "ArrowLeft"
    Then the "Keys" help tab should be selected
    When I press "Home"
    Then the "Table" help tab should be selected
    When I press "End"
    And I press "Escape"
    Then the help dialog should be closed
    When I open the help from the keyboard
    Then the "Keys" help tab should be selected
    And the help's content should be focused

  @help @keyboard
  Scenario: The help takes the focus and Escape gives it back to its button
    When I open the help from the keyboard
    Then the help's content should be focused
    When I press "Escape"
    Then the help dialog should be closed
    And the help button should be focused

  @help @keyboard
  Scenario: The "?" key opens the help, except while typing in a field
    When I press "?" on the first trade row
    Then the help dialog should be open
    And the help's content should be focused
    When I press "Escape"
    And I press "?" in the want field
    Then the want field should contain "?"
    And the help dialog should be closed

  # ADR-021: the help's code loads on demand; a failed load is told and tried again at the next use
  @help @error
  Scenario: A help whose code fails to load is told, and opens on the next try
    Given the code of "the help" fails to load
    When I try to open the help
    Then I should see the message "Couldn't load the help. Check your connection and try again."
    And the help dialog should be closed
    When the connection is back
    And I open the help
    Then the help dialog should have the heading "Help"

  @help
  Scenario: The column headers explain themselves
    Then every column header should have a tooltip

  @help @touch
  Scenario: Tapping a row tells more, and tapping it again hides it
    When I open the help
    And I view the dialog on a phone 390 pixels wide
    And I tap the "Estimate" help row
    Then the "Estimate" help row should tell more
    And the page should have no accessibility violations
    When I tap the "Estimate" help row
    Then the "Estimate" help row should tell no more
    And the help should not ask to hover

  @help @touch
  Scenario: On a touch screen the help says tap and long press, and leaves out what needs a mouse
    When I view the dialog on a phone 390 pixels wide
    And I open the help
    Then the help's "Taps" section should read "Shop on the map: Tap, Row menu: Long press, Sort: Tap a header"
    When I tap the "vs. usual price" help row
    Then the "vs. usual price" help row should tell more
    And the "vs. usual price" help row's explanation should not say "Hover"

  @help @layout @touch
  Scenario Outline: On a phone the <tab> tab reads as a legend: captions on the left, samples on the right
    When I open the help
    And I view the dialog on a phone 390 pixels wide
    And I open the "<tab>" help tab
    Then every caption of the help tab should start at the same x
    And every sample of the help tab should end at the same x
    And no help sample should run into its caption

    Examples:
      | tab    |
      | Table  |
      | Search |
      | Keys   |
  @help @a11y
  Scenario Outline: The help's <tab> tab has no critical accessibility violations
    When I open the help
    And I open the "<tab>" help tab
    Then the page should have no accessibility violations

    Examples:
      | tab    |
      | Table  |
      | Search |
      | Keys   |
