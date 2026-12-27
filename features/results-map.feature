Feature: Results map
  As a buyer comparing offers
  I want to see the shops of my search on the map, the admin shops apart from the players'
  So that I can pick the shops worth the walk and add their trades to the cart

  # One dot per shop of the results, the Nearby circle while that filter is on,
  # one world at a time (ADR-043)

  @results-map @map
  Scenario: The map shows one dot per shop of the results
    Given the app is loaded with mock shop data
    When I search for "diamond" in the want field
    And I open the results map
    Then the results map says "Overworld: 2 shops"
    And the results map is titled "Diamond: 2 shops"
    And the results map shows 2 shop dots
    And the results map explains the dot colours
    And the results map offers no other world

  @results-map @map
  Scenario: Where shops' dots would overlap the best deal shows stacked; its click selects it and flies in, and shops on one spot are listed
    Given the app is loaded with elytra shops at spawn and one far away
    When I search for "elytra" in the want field
    And I open the results map
    Then the results map is titled "Elytra: 5 shops"
    And the results map shows a dot for 4 shops
    And the results map shows the dot for 4 shops stacked, without a count
    And the results map shows 2 shop dots
    And the shop dots move with the map while it zooms
    When I click the dot for 4 shops
    Then the results map zooms in at most two levels
    And a shop is selected on the Map view
    When I go back in the browser
    Then the results map stays at its zoom
    And the results map has no shop selected
    And the results map shows a dot for 4 shops
    When I zoom the results map in to 16 pixels a block on the dot for 4 shops
    Then the results map shows a dot for 2 shops
    And the results map shows 4 shop dots
    And no shown shop dot covers another
    When I click the dot for 2 shops
    Then the results map lists the shops "Ground Elytras" and "Upper Elytras" to pick from
    When I pick "Upper Elytras" from the list
    Then the map should show the shop "Upper Elytras" by "Upper Elytras Owner"

  @results-map @map @touch
  Scenario: A tap on a stacked dot replaces the shop shown; a tap on the map's ground puts it away, and Back brings it back
    # The card used to keep the shop picked before: a tap on a dot for several shops only zoomed, and nothing put it away
    Given the app is loaded with elytra shops at spawn and one far away
    When I search for "elytra" in the want field
    And I open the results map
    And I zoom the results map in to 16 pixels a block on the dot for 4 shops
    And I tap the shop "East Elytras" on the map
    Then the map should show the shop "East Elytras" by "East Elytras Owner"
    When I tap the dot for 2 shops
    Then the map shows the shop whose dot I tapped
    And the results map lists the shops "Ground Elytras" and "Upper Elytras" to pick from
    When I tap the map where no shop is
    Then the results map has no shop selected
    When I go back in the browser
    Then the map shows the shop whose dot I tapped

  @results-map @map @players
  Scenario: The results map puts its shops above the players, in a colour of their own
    Given the app is loaded with mock shop data
    And there is a player "Alice" in the overworld at (50, 50)
    And there is a player "FarAwayPlayer" in the overworld at (50000, 50000)
    When I search for "diamond" in the want field
    And I open the results map with the players online
    Then the results map shows its shops above the player "Alice"
    And the results map colours the players "Alice" and "FarAwayPlayer" unlike its legend

  @results-map @map
  Scenario: A shop on the results map lists its matching trades, ready for the cart
    Given the app is loaded with mock shop data
    When I search for "diamond" in the want field
    And I open the results map
    And I click the shop "Enchanted Items Shop" on the map
    Then the map should show the shop "Enchanted Items Shop" by "EnchantOwner"
    And the results map lists 2 matching trades
    When I add the first listed trade to the cart
    Then the cart badge should show 1

  @results-map @map @players
  Scenario: Clicking a row opens the results map on its shop, among the other results
    Given the app is loaded with elytra shops at spawn and one far away
    And there is a player "Alice" in the overworld at (50, 50)
    And there is a player "FarAwayPlayer" in the overworld at (50000, 50000)
    When I search for "elytra" in the want field
    And I click the row of the shop at (3, 0) with the players online
    Then the map should show the shop "East Elytras" by "East Elytras Owner"
    And the results map lists 1 matching trade
    And the results map is centred on the selected shop
    And the results map shows the trade item "Elytra" instead of the blue pin
    And the results map is titled "Elytra: 5 shops"
    And the results map explains the dot colours
    # The selected shop always shows, under its pin: its neighbours too close to set apart hide behind it
    And the results map shows a dot for 4 shops
    And the results map shows 2 shop dots
    And 1 of the shop dots is in view
    And the results map shows its shops above the player "Alice"
    And the results map colours the players "Alice" and "FarAwayPlayer" unlike its legend
    When I click the shop "Far Elytras" on the map
    Then the results map shows a dot for 4 shops

  @results-map @map
  Scenario: A Nether row opens the results map in the Nether, the overworld a click away
    Given the app is loaded with mock shop data
    When I click on the distance cell of a nether shop
    Then the results map is centred on the selected shop
    And the map coordinates should start with "Nether: "
    And the results map offers the "Overworld"
    When I switch the results map to "Overworld"
    Then the results map has no shop selected
    And the results map offers the "Nether"
    When I switch the results map to "Nether"
    Then the results map is centred on the selected shop
    And the map coordinates should start with "Nether: "

  @results-map @map
  Scenario: Every shop of the search is on the map; a row's Nether shop is selected again on return
    Given the app is loaded with 300 overworld elytra shops and a dearer one in the Nether
    When I search for "elytra" in the want field
    And I click the row of the Nether shop
    Then the results map is centred on the selected shop
    And the results map is titled "Elytra: 301 shops"
    And the map coordinates should read "Nether: 100, 64, 100"
    And the results map offers the "Overworld"
    When I switch the results map to "Overworld"
    Then the results map has no shop selected
    And the results map says "Overworld: 300 shops"
    And the results map offers the "Nether"
    When I switch the results map to "Nether"
    Then the results map is centred on the selected shop
    And the map coordinates should read "Nether: 100, 64, 100"

  @results-map @map @route
  Scenario: A route stop shows its shop alone, in its world, whatever the search
    Given the app is loaded with mock shop data
    And I add a nether shop at (100, 50) to my cart
    When I search for "diamond" in the want field
    And I show the route stop "Blaze" on the map
    Then the results map is centred on the selected shop
    And the map coordinates should read "Nether: 100, 64, 50"
    And the results map is titled "Nether Coords Shop by NetherCoordsOwner"
    And the results map shows 1 shop dot
    And the results map offers no other world

  @results-map @map @flips
  Scenario: A flip's shop shows alone on the map, without the results around it
    Given the app is loaded with a profitable flip between two players
    When I open the Round trips tab of the Opportunities dialog
    And I show the flip's shop "Iron Mine" on the map
    Then the map should show the shop "Iron Mine" by "Ann"
    And the results map is centred on the selected shop
    And the results map is titled "Iron Mine by Ann"
    And the results map shows 1 shop dot
    And the results map offers no other world

  @results-map @map @nearby
  Scenario: With Nearby on, the results map draws its circle and switches worlds
    Given the app is opened at "?near=spawn-1000" with mock shop data
    When I open the results map
    Then the results map says "Overworld: 4 shops"
    And the results map draws the Nearby circle
    When I switch the results map to "Nether (1)"
    Then the results map says "Nether: 1 shop"
    And the results map shows 1 shop dot
