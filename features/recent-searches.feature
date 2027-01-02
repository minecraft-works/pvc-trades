Feature: Recent searches
  As a player who comes back to the same few searches
  I want the searches I made offered when I open a search field's menu
  So that I can make one again, with its pills, in one pick

  @search @keyboard
  Scenario: A search made with Enter is offered under Recent, and choosing it restores it
    Given the app is loaded with mock shop data
    Then the Buying menu should show no recent searches
    When I search for "diamond" in the want field
    And I press "Enter"
    And I click the want field clear button
    And I open the Buying menu
    Then the Buying menu should list the recent searches "diamond"
    When I choose the recent search "diamond"
    Then the want field should contain "diamond"
    And the address should contain "buy=diamond"

  @search @shops
  Scenario: Using the results keeps the search, and choosing it brings back its pills
    Given the app is opened at "?owner=FarOwner&shop=Far+Overworld+Shop" with mock shop data
    When I add the first trade to the cart
    And I remove the shop filter
    And I open the Buying menu
    Then the Buying menu should list the recent searches "at Far Overworld Shop"
    When I choose the recent search "at Far Overworld Shop"
    Then the shop filter should show "Far Overworld Shop"
    And 1 trade should be displayed

  @search
  Scenario: Forgetting recent searches, until Recent is gone
    Given the app is loaded with mock shop data
    When I search for "diamond" in the want field
    And I press "Enter"
    And I search for "sword" in the want field
    And I press "Enter"
    And I click the want field clear button
    And I open the Buying menu
    Then the Buying menu should list the recent searches "sword, diamond"
    When I forget the recent search "sword"
    Then the Buying menu should list the recent searches "diamond"
    When I forget the recent search "diamond"
    Then the Buying menu should show no recent searches

  @search @accessibility @keyboard
  Scenario: Recent searches are kept across visits and work from the keyboard
    Given the app is loaded with mock shop data
    When I search for "diamond" in the want field
    And I press "Enter"
    And I search for "sword" in the want field
    And I press "Enter"
    And I reload the page
    And I empty the want field
    And I press "Alt+ArrowDown"
    Then the Buying menu should list the recent searches "sword, diamond"
    When I press "ArrowDown"
    Then the recent search "sword" should be highlighted
    When I press "Delete"
    Then the Buying menu should list the recent searches "diamond"
    And the recent search "diamond" should be highlighted
    When I press "Enter"
    Then the want field should contain "diamond"

  # Storage another page wrote, or a write cut short: not JSON at all
  @search @error
  Scenario: Recent searches saved broken are dropped, and new ones are kept again
    Given the recent searches were saved as "[{query: sword" on an earlier visit
    And the app is loaded with mock shop data
    Then the Buying menu should show no recent searches
    When I press "Escape"
    And I search for "diamond" in the want field
    And I press "Enter"
    And I click the want field clear button
    And I open the Buying menu
    Then the Buying menu should list the recent searches "diamond"

  @search @touch
  Scenario: On a touch screen a recent search is forgotten and chosen with taps
    Given the recent searches "sword" and "diamond" were kept on an earlier visit
    And the app is loaded with mock shop data
    When I tap the Buying field
    Then the Buying menu should list the recent searches "sword, diamond"
    When I tap the Forget button of the recent search "sword"
    Then the Buying menu should list the recent searches "diamond"
    When I tap the recent search "diamond"
    Then the want field should contain "diamond"
    And the address should contain "buy=diamond"

  @search @accessibility
  Scenario: A search kept while the menu is open does not move its rows
    Given the app is loaded with mock shop data, the recent search "sword" and a controllable clock
    Then the Buying menu should list the recent searches "sword"
    When I press "Escape"
    And I search for "diamond" in the want field
    Then the address should contain "buy=diamond"
    When the clock is paused
    And I press "Escape"
    And I open the Buying menu
    And I move the highlight down 9 rows
    Then the highlighted option in the Buying menu should be "Claim Blocks"
    When 5 seconds pass
    Then "diamond" should be kept as a recent search
    And the highlighted option in the Buying menu should be "Claim Blocks"
    And the Buying menu should list the recent searches "sword"
    When I press "Enter"
    Then the Buying category pill should read "buying Claim Blocks"
    When 100 milliseconds pass
    And I open the Buying menu
    Then the Buying menu should list the recent searches "diamond · Claim Blocks, diamond, sword"
