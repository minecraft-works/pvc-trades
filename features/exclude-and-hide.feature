Feature: Leave out terms, categories, shops and owners
  As a player who knows what I don't want
  I want to leave out words, whole categories and the shops I don't trust
  So that the results only show trades I would take

  Background:
    Given the app is loaded with player and admin shops

  @search @exclude
  Scenario: A "-" term leaves out the trades it matches, in each field
    When I search for '-carrot -"blaze rod"' in the want field
    Then 3 trades should be displayed
    And no trade should sell "Carrot"
    When I search for "" in the want field
    And I search for "-emerald" in the give field
    Then 1 trade should be displayed

  @search @exclude
  Scenario: Excluding a category from the Buying menu shows a "not" pill
    When I open "Exclude categories" in the Buying menu
    And I tick "Food" in the menu
    Then the "not Food" pill should be shown
    And 4 trades should be displayed
    And no trade should sell "Carrot"
    And the address should contain "notlens=food"
    When I remove the "Food" pill
    Then 5 trades should be displayed
    And the address should not contain "notlens="

  @search @hide
  Scenario: Hiding an owner from the row menu, with Undo
    When I right-click the "Wheat" trade
    And I choose "Hide all shops of PlayerOne" from the context menu
    Then 4 trades should be displayed
    And I should see the message "Hidden: all shops of PlayerOne"
    When I choose "Undo" in the message
    Then 5 trades should be displayed

  @search @hide
  Scenario: Hidden owners stay hidden and can be shown again from the Buying menu
    When I right-click the "Wheat" trade
    And I choose "Hide all shops of PlayerOne" from the context menu
    Then I should see the message "Hidden: all shops of PlayerOne"
    When I reload the page
    Then 4 trades should be displayed
    When I open "Hidden shops & owners" in the Buying menu
    And I choose "all shops of PlayerOne" in the menu
    Then 5 trades should be displayed
    And the Buying menu should not offer "Hidden shops & owners"

  @search @hide
  Scenario: When only hidden shops have what I search, the results say so
    When I right-click the "Wheat" trade
    And I choose "Hide this shop" from the context menu
    And I search for "wheat" in the want field
    And the want field's suggestions should be open
    And I press "Escape"
    Then no trades are found, with the hint "1 matching trade in shops you hid"
    When I choose "Hidden shops" in the hint
    And I choose "Farm Stand by PlayerOne" in the menu
    Then 1 trade should be displayed

  # Storage an older page or a broken write left: the entry it can read still hides its owner
  @search @hide @error
  Scenario: Hidden shops saved broken are skipped, and the one that can be read stays hidden
    When the hidden shops are saved as '[{"owner":"PlayerOne"},42,{"place":7},"junk"]'
    And I reload the page
    Then 4 trades should be displayed
    And no trade should sell "Wheat"

  @search @hide @touch
  Scenario: On a touch screen an owner is hidden from the row's long-press menu, and Undo is a tap
    When I long-press the "Wheat" trade
    And I tap "Hide all shops of PlayerOne" in the row menu
    Then 4 trades should be displayed
    And I should see the message "Hidden: all shops of PlayerOne"
    When I tap "Undo" in the message
    Then 5 trades should be displayed

  @search @exclude @keyboard
  Scenario: A category is excluded with the arrows and Enter, and Backspace takes it back
    When I open the Buying menu with the keyboard
    And I arrow down to "Exclude categories" in the Buying menu
    And I press "ArrowRight"
    And I arrow down to "Food" in the Buying menu
    And I press "Enter"
    Then the Buying menu should be closed
    And the "not Food" pill should be shown
    And 4 trades should be displayed
    And no trade should sell "Carrot"
    When I press "Backspace"
    Then 5 trades should be displayed
