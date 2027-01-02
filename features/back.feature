Feature: Back goes back
  As a player moving between the trades, the map and the dialogs
  I want the browser's Back to undo exactly my last step
  So that I land where I was, with the search, filters and map as they were

  # Each step that takes the player somewhere is one history entry (ADR-058
  # §4): a view chosen, a row's map, a shop picked on the map (a stacked dot
  # too, which also flies in), the shop put away by a click on the map's ground,
  # a map opened from a dialog, and a jump to the Trades view with a search
  # (a shop's "All N trades", a collectable's "N trades →"). Back restores
  # the search of the entry before, filters and all, then shows its view, so
  # the Map view finds its map, shop and zoom as it left them.

  Background:
    Given the app is loaded with mock shop data

  @back @map
  Scenario: A shop's "All trades" from the Map view: Back returns to the map without the shop filter, Forward lists them again
    When I search for "diamond" in the want field
    And I open the map for the "Diamond sword" trade
    Then the map should show the shop "Enchanted Items Shop" by "EnchantOwner"
    When I right-click the selected shop on the map
    And I click the map's "All 2 trades" button
    Then the shop filter should show "Enchanted Items Shop"
    And 2 trades should be displayed
    When I go back in the browser
    Then the shop filter should be hidden
    And the want field should contain "diamond"
    And the map should show the shop "Enchanted Items Shop" by "EnchantOwner"
    And the results map is centred on the selected shop
    When I go forward in the browser
    Then the shop filter should show "Enchanted Items Shop"
    And the want field should contain ""
    And the trades show in the table
    When I go back in the browser
    And I go back in the browser
    Then the trades show in the table
    And the shop filter should be hidden
    And the want field should contain "diamond"

  @back @map
  Scenario: A shop picked on the map, then its trades: each Back undoes one step
    When I open the results map
    And I click the shop "Enchanted Items Shop" on the map
    And I click the shop "Diamond Dealer" on the map
    And I right-click the selected shop on the map
    And I click the map's "1 trade" button
    Then the shop filter should show "Diamond Dealer"
    When I go back in the browser
    Then the shop filter should be hidden
    And the map should show the shop "Diamond Dealer" by "DiamondOwner"
    When I go back in the browser
    Then the map should show the shop "Enchanted Items Shop" by "EnchantOwner"
    When I go back in the browser
    And I go back in the browser
    Then the trades show in the table
    And the shop filter should be hidden

  @back @map @cart
  Scenario: A route stop's map from the cart, then the shop's trades: Back opens the map again, then the cart
    Given I add a nether shop at (100, 50) to my cart
    When I show the route stop "Blaze" on the map
    And I list the trades of the shop on the map
    Then a shop filter is on
    And the Map view should be closed
    When I go back in the browser
    Then the shop filter should be hidden
    And the Map view should stay open
    When I go back in the browser
    Then the Map view should be closed
    And the cart dialog should be open

  # The maps' code loads after the first data load; reloaded without it, a row's map can't show: its step is undone
  @back @map @error
  Scenario: A row's map whose code fails to load is told, and leaves no history entry behind
    Given the code of "the map" fails to load
    When I reload the page
    And I open the map for the "Diamond sword" trade
    Then I should see the message "Couldn't load the map. Check your connection and try again."
    And the trades show in the table
    And the step that failed left no history entry: Back leaves the app

  @back @search
  Scenario: A search from a row's menu, right after typing: Back returns to the typed search
    When I search for "diamond" in the want field
    And I right-click the first trade
    And I choose "Buy" for the first item in the context menu
    Then the Buying search should hold that item as an exact name
    When I go back in the browser
    Then the want field should contain "diamond"

  @back @views
  Scenario: Views chosen one after another: Back returns through each, Forward again
    When I choose the "Collectables" tab
    And I choose the "Map" tab
    And I go back in the browser
    Then the Collectables view shows
    When I go back in the browser
    Then the trades show in the table
    When I go forward in the browser
    And I go forward in the browser
    Then the Map view shows the results map in the page, under the search

  @back @views
  Scenario: Back and Forward, again and again, between the trades and a row's map keep the trades' place
    When I scroll the page halfway down in a short window
    And I open the map of the trade row in the middle of the window
    And I go back in the browser
    Then the trades show in the table
    And the page is back where I left it
    When I go forward in the browser
    Then the map dialog should be visible
    When I go back in the browser
    Then the page is back where I left it
    When I go forward in the browser
    And I go back in the browser
    Then the page is back where I left it

  # A phone scrolls by the finger, with momentum, and its window is short on its side: the place is still the one left
  @back @views @map @touch
  Scenario: On a phone, Back from the map of a row tapped halfway down the trades returns to where the finger left them
    When I swipe the trades halfway down on a phone on its side
    And I tap the trade row in the middle of the window
    Then the map dialog should be visible
    When I go back in the browser
    Then the trades show in the table
    And the page is back where I left it

  @back @views @map @keyboard
  Scenario: Escape on a row's Map view does not leave it; Back returns to the trades
    When I open the map for the "Diamond sword" trade
    Then the Map view should stay open
    When I press Escape with focus on the page body
    Then the Map view should stay open
    When I go back in the browser
    Then the trades show in the table
    And the Map view should be closed

  @back @views @map
  Scenario: Listing a shop's trades from the Map view when that shop is already filtered leaves no stale map entry
    When I open the map for the "Diamond sword" trade
    And I right-click the selected shop on the map
    And I click the map's "All 2 trades" button
    Then the shop filter should show "Enchanted Items Shop"
    When I open the map for the "Diamond sword" trade
    And I right-click the selected shop on the map
    And I click the map's "All 2 trades" button
    Then the Map view should be closed
    When I choose the "Collectables" tab
    Then the Collectables view shows
    When I go back in the browser
    Then the trades show in the table
    And the shop filter should show "Enchanted Items Shop"
    And the Map view should be closed