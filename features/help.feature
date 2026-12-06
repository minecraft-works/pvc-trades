Feature: Help and legend
  As a new player
  I want a short explanation of the table's columns, symbols, search and keys
  So that I can read the deals without guessing

  Background:
    Given the app is loaded with mock shop data

  @help
  Scenario: The help explains the columns and symbols of the table
    When I open the help
    Then the help dialog should have the heading "Help"
    And the help should have the sections "Columns, Deal %, Symbols, Rows, Search, Keys"
    And the help should explain "≈−40%" with "Estimate"
    And the help should explain "Chest full" with a struck-through stock
    And the help's deal samples should have the colours of good and bad deals

  @help
  Scenario: The help takes the focus and Escape gives it back to its button
    When I open the help from the keyboard
    Then the help's content should be focused
    When I press "Escape"
    Then the help dialog should be closed
    And the help button should be focused

  @help
  Scenario: The "?" key opens the help, except while typing in a field
    When I press "?" on the first trade row
    Then the help dialog should be open
    And the help's content should be focused
    When I press "Escape"
    And I press "?" in the want field
    Then the want field should contain "?"
    And the help dialog should be closed

  @help
  Scenario: The column headers explain themselves
    Then every column header should have a tooltip

  @help @a11y
  Scenario: The help dialog has no critical accessibility violations
    When I open the help
    Then the page should have no accessibility violations
